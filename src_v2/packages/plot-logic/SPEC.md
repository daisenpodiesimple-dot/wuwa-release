# `plot-logic`（剧情逻辑与漂泊行迹内核）— 功能契约、模块映射与验收清单

> **重构阶段状态**：`V2.3 伴星解耦 + 漂泊行迹 Round 4 务实体验工程升级`
> **对应卡片脚本配置**：`index.yaml`（`剧情逻辑` id `c1ec74d0-112e-474a-8281-617626c42255`，按钮 `🎬 剧情控制台`）

---

## 1. 跨模块契约、存储键与宿主接口

| 类别 | 键名 / 接口 | 源码出处 | 详细说明与约束 |
|---|---|---|---|
| **全局共享数据库** | `WuWaShared = { STORY_MAP, COMPANION_MAP, LOCAL_STORY_MAP, rawStoryText, getStoryDisplayString, computeNextStoryStep, isReady, source, bookName }` | `data/story-db.js` | 挂载至 `globalThis` / `window` / `parent` / `top`。`STORY_MAP` 仅含纯主线（`v1.4` 剥离），`COMPANION_MAP` 汇总全部伴星及其 `origPartNum`、`keyword`（`vX.Y Part N`） |
| **全局派生重算函数** | `calculateStoryLogic(stat_data)` | `core/story-calculator.js` | 挂载至可达全局对象；兼作 R2 Loader `verifyToken`；100% 保留 V1 守卫、三轴关系态度、`归属`（「牵绊/同伴」）分类与伏笔/触发器容错 |
| **伴星共享纯函数** | `COMPANION_TITLE_RE`, `BUILTIN_COMPANIONS`, `compareVersionStr`, `isCompanionCompleted`, `computeAutoCompletedCompanions`, `getCompanionsUnlockedAtVersion`, `getCompanionStatusList` | `shared/contracts/companion.js` | 跨 `plot-logic`、`regex-opening`、`terminal` 统一伴星命名、版本排序与自动解锁语义 |
| **手动指令执行器** | `manualAction(commandObj, hooks, request)`、`plotRuntimeState` | `core/manual-actions.js` | 返回 `Promise<{ ok, reason?, message?, unlockedCompanions?, statData? }>`；支持推进/后日谈切换/章节与场景跳转/开启伴星/退出伴星/设置伴星完成/记录偏移/拒绝AI推进/撤销回滚 |
| **跨版本跳转衔接桥** | `computeSkippedVersions`, `buildJumpTransitionCommand`, `injectPromptToChatInput`, `activateSkippedSummaries`, `clearSkippedSummaries`, `getSkippedSummariesState`, `subscribeTempSummariesChanged` | `core/jump-handoff.js` | 计算跳转跨过的版本号（排除 `1.4`）、生成自然过渡文本、写入 `#send_textarea` 并安全桥接宿主 `window.WUWA_WB_CTRL`（缺失时优雅降级） |
| **运行时事件订阅** | `subscribeRuntimeEvents(listener)`、`getPendingAiAdvanceOffer()` | `core/runtime-flow.js` | 广播 `state-updated`、`ai-offer`、`story-map-updated`、`temp-summaries-changed`；`getPendingAiAdvanceOffer()` 返回当前挂起的 AI 推进建议 |
| **跨模块打开事件** | `wuwa:plot-open`（`detail?: { view }`） | `index.js` / `ui/**` | 供状态栏（顶栏/悬浮条/剧情页）与开场白快捷唤起漂泊行迹面板（支持 `current` / `atlas` / `companions`） |
| **本地 UI 持久化键** | `wuwa.plotTrail.displayMode` (`'full' \| 'minimal'`)、`wuwa.plotTrail.tourSeen.v1` (`'1'`) | `ui/ui-helpers.js` | 包裹 `localStorage` 异常容错，记忆模式偏好与新手引导已读状态 |
| **6 项提示词注入** | `Story_Transition_Prompt`, `Plot_Title_Trigger`, `Location_Scan_Trigger`, `Current_Node_Scan_Trigger`, `Next_Node_Scan_Trigger`, `Rover_Identity_Scan_Trigger` | `core/prompt-injections.js` | 伴星期间 `剧情显示` 保留 `vX.Y Part N`，确保原生绿灯与 `worldbook-ctrl` 自动蓝灯 100% 命中 |

---

## 2. V3 `_storyState` 与伴星解耦核心规则

1. **数据结构（`var-schema` + `_storyState` v3）**：
   - `stat_data.剧情.已完成伴星`（只读 `Record<string, boolean>`）与 `stat_data.剧情.当前伴星`（只读 `string | null`）；
   - `stat_data._storyState` 升级至 `_schemaVer: 3`，新增 `_companionAutoUnlock`、`_companionMigrated` 与 `activeCompanion: { character, sourceVer, stepIdx, returnMain }`。
2. **动态剥离与 `v1.4` 特殊迁移**：
   - 凡匹配 `COMPANION_TITLE_RE` 的条目动态剥离至 `COMPANION_MAP`，不再进入 `STORY_MAP`；`v1.4` 因仅含椿伴星而整体移出主线版本表，`椿` 伴星设为 `unlockAtVer: '1.3'`；
   - 存量旧档（`_schemaVer < 3 && !_companionMigrated`）按所处主线版本自动完成前置伴星（除非 `_companionAutoUnlock === false`）；停留在 `_anchorVer === '1.4'` 或旧版伴星 `Part` 下标的旧档自动无损锚定回主线并切入/标记对应伴星。
3. **伴星期间主线权重与断点保护**：
   - 进行伴星期间保持 `_storyState.{ majorVerIdx, partIdx, _anchorVer }`、`剧情.剧情权重` 与顶层 `剧情权重` 完全不变；
   - `剧情.是否为后日谈` 强制置为 `false`（允许 AI 遵循伴星大纲并输出推进指令）；
   - `剧情.剧情显示` 设为 `v${sourceVer} Part ${origPartNum}: ${rawTitle}`；
   - 伴星末幕推进完成后自动写入 `已完成伴星[character] = true`，清空 `activeCompanion` 与 `当前伴星`，并从 `returnMain` 完整恢复主线/后日谈位置、进度五元组、长期目标与终止条件；
   - 推进主线永不误入伴星；主线版本末节自动计算并返回 `unlockedCompanions`。

---

## 3. 核心模块划分（全部逻辑与 UI 模块单一职责）

### 3.1 数据与内核（`data/` & `core/`）
1. `data/story-db.js` & `data/catalog.js`：主线/伴星双表解析、`VERSION_TITLES`、`WuWaShared` 发布与场景百科目录。
2. `data/attitude-prompts.js`：三轴好感态度、主线/后日谈/伴星过渡提示词模板与场景直达字段构造器。
3. `core/host-env.js`：宿主窗口、TavernHelper / MVU / 世界书 API 与 `#send_textarea` 安全读写封装。
4. `core/jump-handoff.js`：跨版本跳过推导、过渡指令构建与 `WUWA_WB_CTRL` 临时梗概安全桥接。
5. `core/runtime-events.js` / `core/story-state-v3.js` / `core/story-calculator.js` / `core/prompt-injections.js` / `core/manual-actions.js` / `core/mvu-guards.js` / `core/runtime-flow.js` / `core/v1-migration-flow.js`。

### 3.2 漂泊行迹全屏 UI（`ui/`）
1. `ui/plot-trail-shell.js`：Shadow DOM 主控制器、1 秒心跳零闪烁指纹守卫（`tempWbSig` 纳入、`expandedVersions`/`searchOpen`/`tourOpen` 等纯 UI 态隔离）与幂等生命周期清理。
2. `ui/trail-chrome.js` & `ui/trail-delegates.js`：三态响应式顶栏（桌面单行 / 手机竖屏 `.tools-util` + `.tools-nav` 双排 / 横屏单行省高）、通知条临时梗概恢复入口（`.notice-wb-inline`）、骨架挂载与事件委托。
3. `ui/version-stack-view.js` & `ui/atlas-region-view.js`：同版本多幕相册堆叠折叠、三态进度标记与简洁模式紧凑列表视图。
4. `ui/tour-search-ui.js`：4 步新手引导、`?` 一页操作速查卡与章节/角色即时搜索抽屉（输入时保活 `.search-input`）。
5. `ui/confirm-dialog.js`、`ui/jump-handoff-dialog.js` & `ui/trail-actions.js`：跳转弹窗实时计算跳过版本联动勾选框，确认后弹出过渡衔接卡支持微调、「一键填入输入框」（写入 `#send_textarea` 并退出手账）与「复制指令」。
6. `ui/companions-view.js`、`ui/folio-view.js`、`ui/folio-dock.js`、`ui/folio-ledger.js`、`ui/interaction-utils.js`、`ui/ui-helpers.js`、`ui/styles/*.css`。

---

## 4. 验收清单

- [x] **[V1]** 纯主线 `STORY_MAP` 动态剥离全部 9 位伴星（共 16 条目）并移除空洞 `v1.4`；`COMPANION_MAP` 完整保留 `origPartNum` 与 `vX.Y Part N` 关键字
- [x] **[V2]** 主线推进跳过伴星并在大版本末节返回 `unlockedCompanions`（含 `v1.3` 末提醒解锁安可与椿）
- [x] **[V3]** 任意版本/后日谈开启任意伴星时主线 `剧情权重` 毫发无损、`是否为后日谈 === false`、`剧情显示` 保留 `vX.Y Part N`；末幕完结自动标记 `已完成伴星` 并恢复 `returnMain`（进度/目标/终止条件）
- [x] **[V4]** 旧档 `_schemaVer < 3` 自动补齐前置伴星完成记忆；`_anchorVer === '1.4'` 与旧版伴星 `Part` 存档无损迁移；`重置状态` 完整撤回伴星推进与完成状态
- [x] **[V5]** 漂泊行迹 Round 4 UX 工程落地：相册堆叠折叠、三态进度标示、简洁模式切换、搜索与 4 步引导、移动端双排/横屏顶栏与跨版本跳转过渡指令 + 临时梗概自动回收闭环（含 `dist_card/preview/plot-trail-preview.html` 全链路模拟验证）
