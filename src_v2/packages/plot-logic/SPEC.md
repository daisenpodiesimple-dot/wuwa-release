# `plot-logic`（剧情逻辑与漂泊行迹内核）— 功能契约、模块映射与验收清单

> **重构阶段状态**：`V2.4 Round 8 全量统一 14 项支线 + 20 主线版 + 官方双弧波线总览与主线分支树`
> **对应卡片脚本配置**：`index.yaml`（`剧情逻辑` id `c1ec74d0-112e-474a-8281-617626c42255`，按钮 `🎬 剧情控制台`）

---

## 1. 跨模块契约、存储键与宿主接口

| 类别 | 键名 / 接口 | 源码出处 | 详细说明与约束 |
|---|---|---|---|
| **全局共享数据库** | `WuWaShared = { STORY_MAP, COMPANION_MAP, LOCAL_STORY_MAP, LOCAL_COMPANION_MAP, rawStoryText, getStoryDisplayString, computeNextStoryStep, isReady, source, bookName }` | `data/story-db.js` | 挂载至 `globalThis` / `window` / `parent` / `top`。`STORY_MAP` 仅含纯主线 20 版（`1.4`/`2.1`/`2.3` 整版与 `3.4上`/`3.7 P4` 剥离），`COMPANION_MAP` 统一汇总全部 14 项支线及其 `origPartNum`、`keyword`、`questType` |
| **全局派生重算函数** | `calculateStoryLogic(stat_data)` | `core/story-calculator.js` | 挂载至可达全局对象；兼作 R2 Loader `verifyToken`；100% 保留 V1 守卫、三轴关系态度、`归属`（「牵绊/同伴」）分类、`3.4` 权重映射（`weightPartNum = 4/5` → `3404/3405/3406`）与伏笔/触发器容错 |
| **支线共享纯函数** | `COMPANION_TITLE_RE`, `OFFICIAL_SIDE_QUEST_KEYS`, `BUILTIN_COMPANIONS`, `compareVersionStr`, `isCompanionCompleted`, `computeAutoCompletedCompanions`, `getCompanionsUnlockedAtVersion`, `getSideQuestDisplayName`, `getCompanionStatusList` | `shared/contracts/companion.js` | 跨 `plot-logic`、`regex-opening`、`status-bar` 统一 14 项支线命名、版本排序与自动解锁语义（保留内部 MVU 键名） |
| **手动指令执行器** | `manualAction(commandObj, hooks, request)`、`plotRuntimeState` | `core/manual-actions.js` | 返回 `Promise<{ ok, reason?, message?, unlockedCompanions?, statData? }>`；支持推进/后日谈切换/章节与场景跳转/开启支线/退出支线/设置支线完成/记录偏移/拒绝AI推进/撤销回滚 |
| **跨版本/跨幕跳转衔接桥** | `computeJumpContextPlan`, `computeSkippedVersions`, `buildJumpTransitionCommand`, `injectPromptToChatInput`, `activateSkippedSummaries`, `clearSkippedSummaries`, `getSkippedSummariesState`, `subscribeTempSummariesChanged` | `core/jump-handoff.js`、`core/jump-plan.js` | 分解跳过整版与小版本前置分幕（严格排除 14 项支线与 `1.4/2.1/2.3`），安全桥接 `WUWA_WB_CTRL.activateTempJumpSummaries({ versions, parts })` 与 `#send_textarea` |
| **运行时事件订阅** | `subscribeRuntimeEvents(listener)`、`getPendingAiAdvanceOffer()` | `core/runtime-flow.js` | 广播 `state-updated`、`ai-offer`、`story-map-updated`、`temp-summaries-changed`；`getPendingAiAdvanceOffer()` 返回当前挂起的 AI 推进建议 |
| **跨模块打开事件** | `wuwa:plot-open`（`detail?: { view }`） | `index.js` / `ui/**` | 供状态栏（顶栏/悬浮条/剧情页）与开场白快捷唤起漂泊行迹面板（支持 `current` / `atlas` / `companions`） |
| **本地 UI 持久化键** | `wuwa.plotTrail.displayMode` (`'full' \| 'minimal'`)、`wuwa.plotTrail.tourSeen.v1` (`'1'`) | `ui/ui-helpers.js` | 包裹 `localStorage` 异常容错，记忆模式偏好与 5 步聚光灯引导已读状态 |
| **6 项提示词注入** | `Story_Transition_Prompt`, `Plot_Title_Trigger`, `Location_Scan_Trigger`, `Current_Node_Scan_Trigger`, `Next_Node_Scan_Trigger`, `Rover_Identity_Scan_Trigger` | `core/prompt-injections.js` | 支线期间 `剧情显示` 保留 `vX.Y Part N` 或对应大纲触发关键字，确保原生绿灯与 `worldbook-ctrl` 自动临亮 100% 命中 |

---

## 2. V3/V4 `_storyState` 与 14 项统一支线核心规则

1. **数据结构（`var-schema` + `_storyState` v3/v4）**：
   - `stat_data.剧情.已完成伴星`（只读 `Record<string, boolean>`）与 `stat_data.剧情.当前伴星`（只读 `string | null`）；
   - `stat_data._storyState` 升级至 `_schemaVer: 4`（含 `_companionMigrated`、`_sideQuestMigrated` 与 `activeCompanion: { character, sourceVer, stepIdx, returnMain }`），支持新老档将 9 位角色支线与 5 项官方支线（`叶落无声`、`老人、鱼、海`、`唯你的长夏永不凋落`、`边缘行者联动`、`璇心如月寄尘情`）统一迁移。
2. **动态剥离与权重锚点**：
   - 主线纯版共 20 版 62 幕（`1.4`、`2.1`、`2.3` 整版与 `3.4上`/`3.7 P4` 剥离入 `COMPANION_MAP`）；
   - `3.4` 主线两幕（`我们选择天空 (上/下)`）通过 `weightPartNum = 4, 5` 保持 `3404/3405/3406` 权重不变；
   - 支线期间主线 `_storyState.{ majorVerIdx, partIdx, _anchorVer }`、`剧情.剧情权重` 与顶层 `剧情权重` 完全冻结，完结后自动写回 `已完成伴星[key] = true` 并恢复 `returnMain`。

---

## 3. 核心模块划分（全部逻辑与 UI 模块单一职责）

### 3.1 数据与内核（`data/` & `core/`）
1. `data/story-db.js`、`data/catalog.js` & `data/journey-assets.js`：20 版 62 幕主线 + 14 项统一支线（含多幕场景与无剧透悬疑简介）、版本主标题与图床/官方头像路径表。
2. `data/attitude-prompts.js`：三轴好感态度、主线/后日谈/支线过渡提示词模板与场景直达字段构造器。
3. `core/host-env.js` & `core/jump-plan.js` & `core/jump-handoff.js`：宿主接口、纯主线跳转区间分解（跨版 + 同版跨幕前置分幕）与 `WUWA_WB_CTRL` 安全桥接。
4. `core/story-step-engine.js` / `core/story-state-v3.js` / `core/story-calculator.js` / `core/prompt-injections.js` / `core/manual-actions.js` / `core/mvu-guards.js` / `core/runtime-flow.js` / `core/ai-offer-flow.js` / `core/v1-migration-flow.js`。

### 3.2 漂泊行迹全屏 UI（`ui/`）
1. `ui/plot-trail-shell.js` & `ui/trail-delegates.js`：Shadow DOM 主控制器、1 秒心跳防抖与会话状态管理（`expandedVersions`、`expandedBranchAnchors`、`lastExpandedByRegion`、`companionSearchQuery`）、Bug #1 跨区选择无回弹与「定位 / 打开卷宗」职责分离。
2. `ui/trail-chrome.js` & `ui/bg-stage-controller.js`：样式聚合（含 `01-route-tree.css`）、顶栏分段导航（`总览 | 路线 | 支线`）、简洁模式 `.crumb` 三态分化（`地区总览` / 地区筛选名 / `支线`）、通知条与双缓冲 Over-Fade 背景。
3. `ui/atlas-region-view.js`、`ui/version-stack-view.js`、`ui/branch-tree-model.js`、`ui/tree-svg-connectors.js` & `ui/minimal-views.js`：官方双弧圆环与 Catmull-Rom 流动声波总览、金色脊梁主线轴 + 分支连线支线树（含 3+ 支线折叠收纳与自触发保护 `MutationObserver`）、零 `<img>` 纯文字树状简洁模式。
4. `ui/companions-view.js`、`ui/folio-view.js`、`ui/folio-dock.js`、`ui/folio-ledger.js` & `ui/ui-helpers.js`：统一 14 项支线目录（分类型统计、原位保焦实时检索）、多幕支线卷宗左右/键盘翻阅及卷宗内启停/完成操作、简洁模式去头图纯文字卷宗。
5. `ui/command-dock.js`、`ui/spotlight-tour.js`、`ui/tour-search-ui.js`、`ui/confirm-dialog.js`、`ui/jump-handoff-dialog.js`、`ui/trail-actions.js`、`ui/interaction-utils.js` & `ui/styles/00~06*.css`。

---

## 4. 验收清单

- [x] **[V1]** 纯主线 `STORY_MAP` 稳定收敛为 20 版 62 幕；全部 14 项支线（9 位角色 + 5 项官方支线）统一入 `COMPANION_MAP`、`COMPANION_CATALOG` 与 `BUILTIN_COMPANIONS`，`3.4` 权重精确映射 `3404/3405/3406`
- [x] **[V2]** 所有玩家可见 UI 全面改称「支线」（保留内部 MVU 协议键）；全 14 项支线均支持目录检索与多幕卷宗翻阅、启停与完成标定
- [x] **[V3]** Bug #1 修复：展开版本叠卡后切回总览再选原区或跨区不再发生旧焦点回弹拉扯
- [x] **[V4]** Bug #2 修复：同版本跨幕向前跳（如 `v2.0 P1→P3`、`v3.3 P1→P6`）与跨版本跳入非第 1 幕精准点亮分段总结与前置主线，严格排除 14 项支线，1 轮对话后全量恢复
- [x] **[V5]** 简洁模式全视图（总览 / 路线 / 支线 / 卷宗）实现 0 张 `<img>` 纯文字树状排版与独立 `.crumb` 分化，并通过全量单测与 V2 质检门禁
