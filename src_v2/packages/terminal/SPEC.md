# SPEC.md — 「终端」（飞讯 + CG图鉴整合版）V2 模块化重构与验收规范

> 包路径：`src_v2/packages/terminal/`
> 构建产物：
> - 主包：`dist/scripts/feixun.bundle.js` + `dist/scripts/feixun.min.js` → 本地同步 `脚本/飞讯.js`（酒馆脚本库显示名：**终端**）
> - 兼容桥：`dist/scripts/cg_gallery.bundle.js` + `dist/scripts/cg_gallery.min.js` → 本地同步 `脚本/CG图鉴.js`（幂等空壳，清理旧独立图鉴残留，避免双实例冲突）

---

## 1. 整合架构与交互设计（「终端」类微信极简四 Tab 体系）

1. **统一外壳（`#fx-main-panel` 声骸终端）**：
   - 保留 `400px × 90vh (max-height: 1000px)` 手机壳形态、可拖拽悬浮球 `#fx-floating-ball`（含未读红点徽章与生成呼吸脉冲）、面板顶部拖拽移动 + 双击复位 + 底部 `#fx-panel-reset-pill` 独立复位胶囊、点击面板外侧 `#fx-backdrop` 关闭终端、未开局 `#fx-unauth-mask`「终端未授权」毛玻璃遮罩。
   - 顶部状态栏 `.fx-statusbar` 全局常驻：左侧当前游戏时间 `#fx-header-time`（含格式校验警告与点击修改 MVU `当前时间`），右侧 `36G` 信号与实时电量 `#fx-status-battery`。
   - 全局后台任务横幅 `#fx-global-status` 常驻在 `.fx-header` 下方：即使切换其他页面，飞讯后台回复队列与记忆归档进度仍实时显示并可随时一键终止；同时满足 `[开场白]鸣潮开场` 对 `#fx-global-status` 的环境自检。
2. **类微信居中顶栏与底部四 Tab 导航栏（`#fx-bottom-tabs`）**：
   - 固定于 `#fx-main-panel` 底部（`flex-shrink: 0`），仅在一级页面（`飞讯`、`CG图鉴`、`发现`、`我`）显示；点进二级聊天会话 `#fx-view-chat` 或添加角色 `#fx-view-add-char` 时自动隐藏底栏。
   - 彻底隔离酒馆全局 `button:active/:focus` 泛白样式，采用四页签扁平排版：
     1. **飞讯** (`data-root-tab="feixun"`)：气泡图标 + 文字「飞讯」+ 右上角镂空描边红点角标 `#fx-tab-unread-badge`。
     2. **CG图鉴** (`data-root-tab="cg"`)：画框图标 + 文字「CG图鉴」；切换时展示 `#fx-view-cg`，自动刷新角色好感度并渲染图鉴网格。
     3. **发现** (`data-root-tab="discover"`)：指南针图标 + 文字「发现」+ 未读红点 `#fx-discover-badge`；一级列表提供「好友动态」（含最新未读发布人头像红点）与「索拉论坛」双入口。点入「好友动态」页（`#fx-view-moments`）支持类微信顶部自定义封面与跨边个人头像、发动态（正文/本机配图/当前地点/飞讯表情）、手动看新动态与 Ticket 防重刷、单帖直接点赞/评论/回复指定人/看看回应/删除；点入「索拉论坛」页（`#fx-view-forum`）展示「今涯论坛 / 假面沙龙 / 星炬论坛 / 黑海岸内网」四区沉浸渐变头部、头像升起转场、帖子与两级树状楼中楼浏览，复用现有 `#fx-emoji-panel`、`renderTextWithEmojis` 与 `.fx-mom-scene-photo` 随手拍氛围照片卡。
     4. **我** (`data-root-tab="me"`)：人像图标 + 文字「我」；展示本局用户资料卡片（支持自定义 152×152 头像与一键移除头像、自定义飞讯个性签名并注入飞讯 AI 用户身份设定）、独立的「深色模式」快捷开关行，以及直达设置入口：`通用设置`、`飞讯设置`、`动态设置`、`独立 API 设置`与`关于角色卡`。
   - 顶部栏 `.fx-header-main` 居中显示当前视图名称（去除「终端 · 」前缀）：
     - **飞讯列表态**：居中标题「飞讯」，右侧搜索按钮 `#fx-header-search-btn` 与加号按钮 `#fx-header-plus-btn`（动态箭头对齐 + 展开/收起动画气泡菜单：发起群聊 / 添加角色 / 飞讯设置 / 独立 API 设置）。
     - **飞讯会话态**：左侧返回按钮 `#fx-back-btn`，居中显示角色/群聊名 + 个性签名/群成员 `#fx-header-sign`，右侧 `···` 按钮 `#fx-chat-more-btn`（记忆归档日志 / 群聊管理 / 飞讯设置 / 独立 API 设置；从列表或会话点入设置后点返回直接回到原视图）。
     - **CG图鉴态**：居中标题「CG图鉴」，右侧搜索按钮 `#cg-header-search-btn`（与飞讯统一搜索框展开动画）与加号按钮 `#cg-header-plus-btn`（检查图鉴更新 / 清除图鉴缓存）；角色切换栏支持鼠标按住拖动 + 右侧 `▾` 向下展开动画抽屉（点选自动收起）。
     - **发现 / 我 / 内嵌设置与独立 API**：居中对应标题，二级页左侧提供 `<` 返回；当开启「去除背景遮罩（悬浮窗模式）」时，所有视图右上角常驻关闭按钮 `#fx-float-close-btn`；所有弹窗内嵌于 `#fx-main-panel` 跟随终端窗口位置移动。
   - **终端悬浮球图标系统**：静态 UI 图标存放在 GitHub `TerminalIcons/` 并经 jsDelivr 多源加载缓存，按 3×3 固定顺序提供 `漂泊者`（默认）、`瑝珑`、`黎那汐塔`、`拉海洛`、`新联邦`、`残星会`、`黑海岸`、`飞讯`、`小手机` 9 款二维扁平图标，支持自由调节旋转倾斜角度（默认 `0°`）。
   - **本人头像同步机制**：`fx_user_profile` 按当前聊天存档（`chat`）独立保存；默认无头像时终端会话与正文楼层 `[美化]飞讯记录小手机` 均不显示本人头像，设置后双端同步展示本人头像，移除后立即恢复不显示。

---

## 2. 原「飞讯 v3.3.0」100% 等价保留清单

1. **数据库与角色动态状态**：
   - 完整保留 `FEIXUN_DB` 内置角色与初始表情、秧秧剧情权重 `> 3503` 自动切换玄翎形态头像与新签名、NPC 漂泊者性别与存在性判定、`stat_data._已知角色名单` 提前解锁、强行解锁与重新锁定 (`fx_forced_unlocks`)、置顶 (`fx_pinned_chars`)、沉底 (`fx_bottom_chars`)、自定义角色增删与 152×152 居中裁剪头像 (`fx_custom_chars` 全局+聊天双写)。
2. **表情包热更新与懒缓存子系统**：
   - 启动拉取 `https://wuwaimages.dpdns.org/emoji_map.json`（缓存至全局变量 `fx_emoji_map_cache`，断网回退内嵌 `FX_EMBEDDED_EMOJI_MAP`）；
   - 最近使用 (`fx_recent_emojis`)、全局收藏夹 (`fx_favorite_emojis`，气泡旁与面板内五角星双向同步)、按剧情权重/当前角色/漂泊者性别自动激活分组 + 手动强制解锁分组 (`fx_manual_emoji_groups`)；
   - 多 CDN 镜像容错重试 (`testingcf` → `fastly` → `cdn` → `gcore` → `raw.githubusercontent`) + `requestIdleCallback` 单并发空闲懒缓存至 `feixunImgCacheDB`。
3. **消息收发、引用、时间分隔与批量删除**：
   - 0ms 乐观上屏 (`__fxPendingLogs` + `withStoreLock` 串行落盘)、换行自动拆分为多条批量发送、临时发送 (`#fx-newline-btn`，只上屏不触发回复，空输入框点发送再合并触发)、群聊空输入框摇骰子随机群友发言 (`fa-dice`)；
   - 双击他人头像触发「戳一戳」(`handlePokeAction` + 窗口抖动 + AI `{{poke}}` 反戳)；
   - 微信风双向消息引用 (`fxSetPendingReply` 群聊自动 `@`、AI `[引用:#编号]` 解析、点击气泡下方引用条自动扩页滚动并高亮原消息)；
   - 微信/QQ 风动态居中时间分隔条（点击切换简短/完整时间）、单条时间异常红标一键修复 (`fxFixTime`) 与手动编辑弹窗 (`fxEditTime`)；
   - 末段连续用户消息合并撤回重编辑 (`fxEditMessage`) + 批量勾选删除模式 (`fxEnterBatchMode` 行遮罩勾选、全选当前分页、自动检测并合并清理关联归档摘要、按楼层去重合并重写物理楼层)。
4. **AI 生成队列、四模式思维链、主动消息与记忆归档**：
   - 最大 5 条任务队列（私聊自动插队至群聊之前）、同频道连续发言合并遮罩 (`maskedCharKey`)、世界书 `[Pro]` 词条读取与 `EjsTemplate` 渲染、最新 system/飞讯楼层扫描池补偿 (`buildFeixunScanInject`)；
   - 四种思维链模式自动识别与手动切换（`gemini` 2.5/3.0/3.1 预填充、`gflash` 3.x/4.x 非预填充反思考路由+尾部随机噪声、`glm`、`deepseek`），独立自定义 API 与预设增删改查 (`fx_custom_api` / `fx_custom_api_presets`)；
   - 主动消息子系统：监听酒馆主聊天 `GENERATION_ENDED`，支持楼层间隔、触发概率、好感度门槛、线性好感加权、连发抑制、默认/白名单模式、黑白名单管理、状态监视器与「手动触发一次」，`<fx_skip>` 自动回滚楼层计数；
   - 记忆归档引擎：孤儿总结锁自愈清道夫、队列中途内联归档 + 后台 4s RPM 限流总结队列、归档日志弹窗（重新扫描、全部重置、单条删除释放锁、点击正文行内编辑保存）。
5. **正文物理注入与世界书同步双引擎**：
   - 正文 `<feixun_log player="...">` 统合楼层注入（严守 `fx_owner_floor_id` 防脏数据继承误杀、面板未打开时防剧透暂缓注入、一键隐藏/恢复正文注入）；
   - 世界书 `[chat_history]_<fx_wb_uid>` 深度注入（切聊天自动清理异 UID 脏词条、`fxResolveTargetWb` 实书存在性核验防幽灵建书、支持「正文 / 世界书 / 共存」三模式切换）；
   - 向宿主暴露 `window.parent.__FX_ASSETS__` 并派发 `fx-assets-ready` / `fx-phone-prefs-changed`，100% 兼容 V2 `[美化]飞讯记录小手机` 正则。

---

## 3. 原「CG图鉴 v1.12.1」100% 等价保留清单

1. **远程映射与多级回退**：
   - 实时拉取 `https://wuwaimages.dpdns.org/cg_map.json`（规范化无序键深比较 `cgMapEqual`），更新后同步写入 `stat_data.插图系统`（供世界书 `09_📌CG插图` EJS 读取）与全局变量 `cg_config`，失败回退 `cg_config` → `EMBEDDED_CG_MAP`。
2. **三级图片缓存与缓存版本戳**：
   - 内存 LRU (`CG_IMG_MEM_LIMIT = 30`) → IndexedDB (`wuwa_cg_cache` / `imgs`) → R2 直链；
   - `localStorage.CG_CACHE_EPOCH` 版本戳机制：清除缓存时版本戳 `+1` 并附带 `?cb=` 绕过浏览器与 CDN 缓存重新拉取最新图。
3. **三级独立解锁体系与好感度读取**：
   - 真实收集 (`unlocked_cg`，聊天变量) ∪ 满好感虚拟预览 (`unlocked_cg_virtual`，好感度 `≥ 100` 可开关，`updateVariablesWith` 整键替换确保关闭时彻底删键) ∪ 搜索框秘籍作弊码 (`cg_cheat_unlock`，输入 `上上下下左右左右ba` 等唤醒开关，关闭即隐藏且不污染真实解锁数据)。
   - 好感度优先读取 `stat_data.女性角色`（兜底 `stat_data.羁绊列表`），角色列表与角色芯片按好感度降序排列，展示贡献者名单与多形态切换。
4. **全屏高清查看器 (`#cg-viewer`)**：
   - 当前角色与形态下已解锁场景（SFW → NSFW，1..编号上限）排成连续线性序列；
   - 流式 `fetch` 字节级环形进度条 (`#cg-v-loading`) + `AbortController` 切图取消 + `Blob` URL 回收 + 后两张后台预加载；
   - 支持滚轮翻图、键盘 `←/→/Esc`、双击缩放、鼠标拖拽平移、手机单指左右滑翻图、双指捏合定点缩放 (`cgViewerZoomAt`)、上一场景/下一场景快捷跳转。
5. **正文楼层插图卡渲染与非法标签自净**：
   - 监听宿主 DOM 将 `<pic>...</pic>` 元素或转义文本渲染为 `.cg-card`，接管图卡点击看大图、切换图1/图2、`{{roll:N}}` 残留自愈与缓存优先替换；
   - 扫描最新 2 个 AI 楼层 (`scanLatestForUnlocks`)：合法 `<pic>` 自动记录真实解锁，不在 `cg_map` 内的幻觉/非法 `<pic>` 整行从消息原文抹除 (`setChatMessages`) 防裂图。

---

## 4. 存储键名与全局契约核对表（100% 向后兼容）

| 作用域 | 键名 | 用途 |
|---|---|---|
| Chat 变量 | `feixun_logs`, `fx_groups`, `fx_unread`, `fx_summaries`, `fx_wb_uid`, `fx_proactive_state`, `fx_forced_unlocks`, `fx_pinned_chars`, `fx_bottom_chars`, `fx_custom_chars`, `fx_manual_emoji_groups`, `fx_moments`, `fx_moments_auto_state`, `fx_forum`, `fx_forum_auto_state` | 飞讯会话数据、好友动态、索拉论坛与本局状态 |
| Chat 变量 | `unlocked_cg`, `unlocked_cg_virtual`, `cg_cheat_unlock` | CG 图鉴真实解锁、满好感预览与作弊开关 |
| Global 变量 | `fx_global_config`, `fx_theme_mode`, `fx_ball_position`, `fx_panel_position`, `fx_custom_chars`, `fx_emoji_map_cache`, `fx_recent_emojis`, `fx_favorite_emojis`, `fx_phone_card_prefs`, `cg_config` | 终端跨聊天全局配置与缓存 |
| Message 变量 | `stat_data.当前时间`, `stat_data.剧情权重`, `stat_data.女性角色`, `stat_data._已知角色名单`, `stat_data.插图系统` | MVU 联动读写字段 |
| LocalStorage | `fx_phone_card_prefs`, `cg_gallery_theme`, `CG_CACHE_EPOCH` | 本地偏好与缓存纪元戳 |
| IndexedDB | `feixunImgCacheDB` (`images`), `wuwa_cg_cache` (`imgs`), `feixunMomentsMediaDB` (`media`) | 飞讯头像/表情缓存、CG 大图缓存、动态配图与封面 |
| 宿主全局挂载 | `__FX_ASSETS__`, `FeixunShared`, `FeixunMainline`, `openCGGallery`, `recordCGUnlock`, `cgSwitchImg`, `openCGFull`, `cgImgOnLoad`, `matchCGCharacter`, `__CG_CHARACTERS__` | 跨脚本 / 跨正则 / 世界书 EJS 契约接口 |
| Chat 变量（联动） | `fx_checkpoints` | 正文 `<fx_timer>` 设立的待触发时间检查点队列 |

---

## 4.1 酒馆正文 ↔ 飞讯终端双向联动（v4.1 新增）

1. **五大正文协议标签**：
   - `<fx_msg from="..." to="..." time="...">正文</fx_msg>`：原位直发飞讯，自动补全索拉里斯标准时间，在正文水合为可同对象邻接合并的 `.fx-inline-sms-card`（带真实头像、表情包图片渲染、日夜双主题与「回信 ▸」一键跳转会话按钮），同时以 `source: 'main'` + `isInjected: true` 入库飞讯，绝不二次生成 `<feixun_log>` 楼层。
   - `<fx_call char="..." intent="..."/>`（或 `group="..."`）：正文幕后指导飞讯 AI 结合角色 `[Pro]` 词条与表情包库生成即时来信。
   - `<fx_timer char="..." due="..." intent="..."/>`（支持索拉里斯绝对时间与 `+30m`、`+2h`、`明天 08:00` 等相对时间，支持 `cancel="true"`）：登记至 `fx_checkpoints`，在后续轮次 `Mvu.events.VARIABLE_UPDATE_ENDED` 推进 `stat_data.当前时间` 到达目标时刻后自动唤醒飞讯 AI 履约发信（同场自动判 `<fx_skip>` 静默核销）。
   - `<fx_group name="..." members="角色A,角色B"/>`：剧情内自动创建飞讯群聊并拼合群头像。
   - `<fx_forum_seed forum="..." topic="..."/>`：将正文发生的公开事件投递至索拉论坛待热议种子队列（仅成功刷新对应板块后核销，随重roll/删楼自动对账撤回）；同时支持在「论坛设置」配置地区解锁查看、刷新帖数、随机参考本区角色数、发帖自动回应、后台自动刷新与正文摘要同步。
2. **幽灵对账与单轮仲裁**：
   - 监听 `MESSAGE_SWIPED` / `MESSAGE_EDITED` / `MESSAGE_DELETED` / `MESSAGE_SWIPE_DELETED` 自动撤除被重roll或删楼的 `source: 'main'` 消息、未发言新建群聊与挂起检查点，重算未读红点。
   - 正文合理触发内置角色的联动标签时自动写入 `fx_forced_unlocks` 解锁联系人；主聊天生成期间若共用主 API 自动礼让等待；单轮按 `<fx_call>` > 到期 `<fx_timer>` > 随机主动消息仲裁。

---

## 5. 机器质检与真机验收清单

- [x] **V1 静态规范门禁**：单源码文件 ≤ 400 行（静态字典文件声明豁免），零内联事件（`onclick=`/`onload=`/`onerror=` 全部清零），零未登记全局变量，`npm run v2:verify` `0 errors, 0 warnings`。
- [x] **V2 构建与双入口产物校验**：`npm run v2:build` 成功产出 `feixun.min.js`（含 `FEIXUN_DB` 与哨兵 `FX`）与 `cg_gallery.min.js`（含 `EMBEDDED_CG_MAP` 与哨兵 `CG`），`node --check` 通过。
- [x] **V3 核心算法等价单测**：时间解析与分隔条判定、`<feixun_log>` 格式化、表情归一化与分组激活、CG `cgMapEqual` / `<pic>` 合法性校验 / 解锁统计、`openCGGallery` 切页路由在 Node VM 下全部断言通过。
- [ ] **V4 开场白环境自检兼容**：`[开场白]鸣潮开场` 的 `feixun` (`#fx-global-status`) 与 `cggallery` (`openCGGallery`) 两项绿灯全亮。
- [ ] **V5 终端底部双 Tab 切换实测**：底部「飞讯 / CG图鉴」顺滑切换、未读角标同步、日夜主题同步、正文图卡点「图鉴」直达终端 CG 图鉴页。
