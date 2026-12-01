# `plot-logic`（剧情逻辑 + 剧情数据库）— 功能契约、模块映射与等价重构验收清单

> **重构阶段状态**：`Phase 1 纯结构等价拆解已完成（酒馆实测通过）`
> **对应正式版基准文件**：
> 1. `scripts_src/plot_logic/src/00-core-logic.js`（478 行）、`01-ui-controls.js`（961 行）、`02-runtime-flow.js`（458 行）
> 2. `tavern_sync/Character/WuWa Solaris-3 MVU Edition/脚本/剧情数据库.js`（1107 行，含 `rawStoryText` + `parseStory` + `WuWaShared` + `[834守望] DB`）
> **对应卡片脚本配置**：`index.yaml`（`剧情数据库` id `1e4ad321-b211-4d66-a077-37f74a273474`；`剧情逻辑` id `c1ec74d0-112e-474a-8281-617626c42255`，按钮 `📖 剧情控制台`）

---

## 1. 跨模块契约、存储键与宿主接口（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码出处 | 详细说明与重构铁律 |
|---|---|---|---|
| **全局共享数据库** | `WuWaShared = { STORY_MAP, rawStoryText, isReady: true, source }` | `data/story-db.js` | 挂载到 `globalThis` / `window` / `parent` / `top`；开场白正则 `regex-opening` 依赖其 `STORY_MAP` 渲染章节下拉与通过环境自检 `storydb`。**Phase 2 升级：彻底取消独立 `剧情数据库.js` 脚本**，由 `plot-logic` 启动及换卡/世界书同步后直接调用 `getWorldbook` 扫描当前绑定世界书内的规范化 `✍️` 剧情条目动态生成权威 `STORY_MAP`（未绑定世界书时回退内置兜底表），确保章节树与玩家本地世界书 100% 锁死同步 |
| **全局派生重算函数** | `calculateStoryLogic(stat_data)` | `00-core-logic.js` L91-L371 | 挂载到 `globalThis` / `window` / `parent` / `top`；开场白正则（环境自检 `storyctrl` + 0 楼初始化）与状态栏正则（MVU 编辑后重算）直接调用，同时是 R2 热更新加载器 `VERIFY_TOKEN` |
| **NPC 漂泊者用户编辑放行锁** | `__fxUserNpcEdit` | `02-runtime-flow.js` L400-L401 | 状态栏用户编辑 `NPC漂泊者` 时写入时间戳；`VARIABLE_UPDATE_ENDED` 在 `Date.now() - ts < 3000` 内放行修改，其余情况一律拦截 AI 篡改并还原 `oldVars.stat_data.NPC漂泊者` |
| **全局变量（深浅色）** | `getVariables({ type: 'global' }).wuwa_story_ui_dark` | `01-ui-controls.js` L31-L45 | 布尔值，默认 `true`（深色模式），通过 `updateVariablesWith` 持久化 |
| **全局变量（缩放模式）** | `getVariables({ type: 'global' }).wuwa_story_ui_size` | `01-ui-controls.js` L48-L61 | `'large'`（默认，1.5x 逐值缩放 255px）或 `'small'`（1x 紧凑 170px） |
| **全局变量（跳转窗坐标）** | `getVariables({ type: 'global' }).wuwa_story_jump_pos` | `01-ui-controls.js` L498-L518 | `{ left, top } | null`，章节跳转弹窗拖动位置记忆与复位胶囊联动 |
| **酒馆助手脚本按钮** | `🎬 剧情控制台` | `02-runtime-flow.js` L20-L45 | `replaceScriptButtons` / `appendInexistentScriptButtons` + `getButtonEvent` + `eventOn` 切换 `#wuwa-story-ui` 显隐并执行越界夹紧 |
| **6 项静默/过渡提示词注入** | `Story_Transition_Prompt`, `Plot_Title_Trigger`, `Location_Scan_Trigger`, `Current_Node_Scan_Trigger`, `Next_Node_Scan_Trigger`, `Rover_Identity_Scan_Trigger` | `00-core-logic.js` L376-L477 | `Story_Transition_Prompt` 为 `in_chat` 深度 0 系统提示（`currentDepth > triggerDepth + 1` 自动过期清理）；其余 5 项为 `position: 'none', should_scan: true` 零 Token 世界书绿灯触发器；启动时额外清理遗留 `Chapter_Transition_Guide` / `OneOff_Transition_Guide` / `Transition_Guide_Persistent` |
| **防盗守望哨兵** | `[834守望]` 实例 `SL` / `DB` | `manifest.json` L12, `剧情数据库.js` L177 | 由 `src_v2/tools/build.mjs` 在打包阶段分别注入 `SL`（`plot_logic`）与 `DB`（`story_db`），源码层保持 100% 纯净 ESM |

---

## 2. 核心业务逻辑与特判分支清单（逐条复刻，零删减）

1. **剧情数据库解析（`data/story-db.js`）**：
   - 完整保留 `v1.0 Part 1` 至 `v3.8 Part 2` 共 86 条章节数据；
   - 支持标准 `vX.Y Part N: 标题`、无标题 `vX.Y Part N`（填 `"未知章节"`）、无 Part 号 `vX.Y: 标题`（归为 Part 1），缺号自动补齐 `"未知过渡章节"`；
   - 后日谈标题生成时自动剥离末尾 `(上)/(中)/(下)` 或 `（上）/（中）/（下）`，格式为 `v${verStr} 后日谈: ${cleanTitle} (已完结)`。
2. **`calculateStoryLogic(stat_data)` 全量派生规则**：
   - 自动删除女性角色废弃字段：`额外信息.角色称号`、`特写`、`私密资料.偏爱玩法`；
   - 过渡期过期清理：`currentDepth > triggerDepth + 1` 时清空 `_trans_prompt`、`_trans_depth`、`_backupContext`；
   - `_anchorVer` 版本号锚点校准：当章节表插入新项导致 `majorVerIdx` 偏移时，按 `_anchorVer` 自动找回对应 `version` 下标；
   - 指令处理优先级：
     1. `重置高潮计数_角色名`（支持 `'主角'/'user'/'me'` 不区分大小写或具体女性角色名）；
     2. 章节跳转：`跳转版本_选项`（`{ v, p, ps }`）优先，其次文本正则 `跳转版本`（`v?(\d+\.\d+)(?:\s+Part\s+(\d+))?`），再其次单独 `修改后日谈模式为`；发生跳转时同步覆写 `已完成的上一个事件`、`已完成的上一个事件节点`、`当前演绎事件`、`当前演绎事件节点`、`即将进行的下一个事件节点`；
     3. `推进剧情 === true`：统一处理「普通小节 → 下一小节」「版本末节 → 本版后日谈」「中间小节后日谈 → 下一小节主线」「版本末节后日谈 → 下一大版本 Part 1」「最终版本末节后日谈 → 保持并弹警告」，同步重置事件五元组；
   - 权重计算：`baseWeight = major * 1000 + minor * 100`，主线 `+ partVal`，后日谈 `+ 1 + partVal`；
   - 角色显隐与好感态度：11 档好感度文本映射 `_对主角的态度`；在场角色将非空 `私密资料.性爱日志` 转为数字键对象 `{"0": ...}`、空数组保持 `[]`（防 AI 误学 `{}` 写错 JSONPatch）；离场角色仅暴露 `{ 是否在场: false, 好感度, 外貌特征, _提示 }`；每次重建 `_已知角色名单` 杜绝幽灵残留；
   - 精简模式平行字段：生成 `_精简模式女性角色显示` 与 `_精简模式主角信息显示`；
   - 伏笔容错归一化：若 AI 将 `伏笔` 写成对象则自动 `Object.values` 回收为数组，非空映射为数字键对象赋给 `_伏笔显示`，空数组保持 `[]`；
   - 指令归零：每次计算末尾重置 `指令` 五个键为 `null`。
3. **MVU 更新拦截与自动逻辑流（`core/runtime-flow.js`）**：
   - **离场女性角色保护**：旧状态不在场 → 新状态变为在场时，以旧数据为基底仅放行 AI 修改 `额外信息.内心想法`、`当前穿着`、`物品`、`好感度`；旧状态不在场 → 仍不在场时，仅放行 `好感度`；
   - **NPC 漂泊者防篡改保护**：非状态栏主动编辑（3 秒时间窗外）一律还原 `oldVars.stat_data.NPC漂泊者`；
   - **AI 跳转指令**：楼层 `<= 2` 静默初始化并提示成功；楼层 `> 2` 弹出 `confirm` 让玩家确认或取消（确认前备份 `_backupContext` 并注入过渡提示词）；
   - **AI 推进指令**：首层（`<= 0`）直接拦截；其余楼层先弹「章节终止条件确认」，若恰逢大版本主线末尾再弹「大版本完结提示（进入后日谈 vs 跳过后日谈直达下一版本 Part 1）」，取消第二弹窗且存在下一版本时通过精准跳转落位至下一版本 Part 1；
   - **1 秒心跳与防卡死落盘**：面板可见时刷新 UI；当 `_storyState` 存在但 `剧情显示` 为空/`'初始化中...'`/`'Data Error'`、`!剧情权重` 或 `是否为后日谈` 失步时，在 `!isLogicUpdating && !isPersisting` 互斥锁保护下自动重算并 `Mvu.replaceMvuData` 落盘（2s 冷却）。
4. **手动控制台与章节跳转弹窗（`ui/`）**：
   - `#wuwa-story-ui` 支持深浅色切换（🌙/☀️）、1x/1.5x 逐值缩放切换（📐/📏）、标题栏拖拽（jQuery UI draggable）与主窗口/visualViewport 缩放防出界夹紧、状态详情折叠抽屉；
   - 首层（`depth <= 0`）全部操作按钮置灰显示「首层禁用」；过渡锁定期间（`_trans_prompt` 非空）禁用推进/后日谈/跳转，高亮显示绿色「↺ 撤销并解除锁定」按钮支持一键深度回滚 `_backupContext`；
   - `#wuwa-story-jump-card` 支持顶部拖拽、双击/双触复位、独立底部「↺ 恢复默认位置」胶囊、剧情选择须知卡片、当前章节标记与自动居中滚动、勾选直接进入后日谈。

---

## 3. 模块化拆分结构（11 个高内聚源码文件，全部 ≤ 300 行）

1. `data/story-db.js`：86 条章节原始数据、解析器、`WuWaShared` 发布与读取、标题生成与章节推进纯计算函数。
2. `data/attitude-prompts.js`：11 档好感度态度文案、跳转/推进/后日谈切换过渡提示词模板与章节选择须知常量。
3. `core/host-env.js`：宿主窗口与 TavernHelper `$` 获取、无依赖深拷贝/深比较兜底、MVU/全局变量/提示词注入安全封装。
4. `core/story-calculator.js`：`calculateStoryLogic` 完整纯函数与全局挂载导出。
5. `core/prompt-injections.js`：6 项动态/静默提示词同步与历史遗留 ID 清理。
6. `core/manual-actions.js`：运行态共享状态单子与控制台手动指令执行器（含 `_backupContext` 深度备份与回滚）。
7. `core/mvu-guards.js`：`VARIABLE_UPDATE_ENDED` 离场女性角色字段锁定与 NPC 漂泊者防篡改守卫。
8. `core/runtime-flow.js`：AI 跳转/推进双阶段确认流与 1 秒心跳补算落盘。
9. `ui/styles.js`：深/浅双色板与按 `sc`（1 / 1.5）逐值缩放的悬浮窗及章节跳转弹窗样式生成器。
10. `ui/jump-modal.js`：章节跳转弹窗渲染、视口夹紧、拖拽与双击复位、底部复位胶囊联动。
11. `ui/console-panel.js`：`#wuwa-story-ui` 悬浮窗单次挂载、增量字段刷新、深浅色/大小切换重建与销毁清理。
12. `index.js` & `db-entry.js`：`plot_logic` 主装配入口（含 `mountSingletonRuntime` 幂等 `teardown` 热重载清理）与 `story_db` 独立数据库入口。

---

## 4. 真机联调验收清单

- [x] **[V1]** 启动与环境自检：加载卡片后无报错，开场白环境自检中「剧情数据库 (`WuWaShared.STORY_MAP`)」与「剧情逻辑 (`calculateStoryLogic`)」双绿灯就绪，开场白 P3 版本下拉列表完整显示 `v1.0` ~ `v3.8`
- [x] **[V2]** 悬浮窗外观与交互：点击酒馆脚本按钮「📖 剧情控制台」正常呼出/隐藏悬浮窗；🌙/☀️ 深浅色切换、📐/📏 大小切换（1x/1.5x）跨刷新持久生效；拖拽与窗口缩放自动夹紧正常；「状态详情」折叠展开显示当前楼层/模式/过渡锁定/剧情权重
- [x] **[V3]** 首层保护与心跳补算：0 楼时按钮全部禁用并显示「首层禁用」；进入 1 楼后「初始化中...」能被心跳自动补算落盘为真实章节标题且状态栏同步显示正常
- [x] **[V4]** 手动推进 / 后日谈切换 / 章节跳转 / 撤销回滚：点击「推进至下一章节」「强制进入/退出后日谈」「🚀 选择章节跳转（含拖拽与复位胶囊）」均能更新章节并进入 `已锁定 T:N` 状态，点击「↺ 撤销并解除锁定」能 100% 回滚章节与事件节点
- [x] **[V5]** AI 自动指令与大版本完结双弹窗：AI 输出 `指令.跳转版本`（`<=2` 楼静默、`>2` 楼弹窗确认）与 `指令.推进剧情`（普通小节单弹窗、大版本末节追加「进入后日谈 vs 跳过直达下一版本 Part 1」双弹窗）行为与旧版完全一致
- [x] **[V6]** 离场角色保护与状态栏联动：离场女性角色除好感度外不被 AI 覆盖；AI 擅改 `NPC漂泊者` 被自动拦截还原，而在状态栏手动编辑 `NPC漂泊者` 正常放行生效
