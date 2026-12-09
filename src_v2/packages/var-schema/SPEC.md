# `var-schema`（变量结构）— 功能契约与模块索引

> **模块定位**：MVU 核心变量 Zod Schema 注册器（对应角色卡内脚本 `脚本/变量结构.js` R2 Loader 热更新包）。

---

## 1. 跨模块契约、全局标识与宿主接口（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 说明 |
|---|---|---|
| **MVU Schema 注册接口** | `registerMvuSchema(Schema)` | 按 3 路 CDN 回退拉取 `mvu_zod.js`（`testingcf.jsdelivr.net` → `fastly.jsdelivr.net` → `cdn.jsdelivr.net`，单源 8s 超时），DOM 就绪后构建并注册 Schema |
| **环境自检就绪标记** | `__wuwa_varstruct_loaded__ = true` | 已在 `src_v2/shared/contracts/registry.js` (`ALLOWED_GLOBAL_KEYS.WUWA_VARSTRUCT_LOADED`) 登记；注册成功后同步挂载到 `globalThis` / `window` / `hostWin` / `top`，供开场大厅自检与 R2 Loader `verifyToken` 探测 |
| **运行时单例槽** | `__WUWA_V2_RUNTIME__['var-schema']` | 通过 `mountSingletonRuntime` 注册幂等 `teardown()`，热重载时立即中断 CDN 拉取与 `z` 轮询 |
| **失败告警原则** | `toastr.error`（静默成功） | 正常加载保持零弹窗；全部 CDN 源加载失败或 `registerMvuSchema` 异常时弹出克制直白的 `toastr.error`（无 `toastr` 时回退 `console.error`） |
| **防盗守望哨兵** | `[834守望]` 实例 `SV` | 由 `src_v2/tools/build.mjs` 根据 `package.meta.json` 的 `"sentinelInstanceId": "SV"` 在打包阶段自动注入 |

---

## 2. MVU V2 `stat_data` 二级域字段契约

1. **基础转换原语（`core/primitives.js`）**：
   - `nonNegInt(fallback)`：复用 `shared/contracts/economy-constants.js` 的 `clampShellCredits`
   - `smartBoolean`：兼容 `'true'/'yes'/'1'`、`1` 与布尔值，保留 `null`/`undefined` 以配合 `.nullable()` / `.prefault()`
   - `smartNullableBoolean`：显式将 `null`、空串、未知文本及非法对象归一化为 `null`
   - `clampIntSafe(min, max, fallback)`：整数钳制器，遇到非法字符串（如 `"较高"`）或异常类型时安全回落 `fallback`
2. **子域 Schema（`core/sub-schemas.js`）**：
   - `SexStatusSchema`：`是否正在性爱`、`高潮进度 (0~100)`、`高潮计数`、`_高潮次数上限 (5)`
   - `PrivateInfoSchema`：`已经历初夜`、`性爱经验`、`持久痕迹`、`性爱日志`；热路径仅在存在旧键 `是否经历初夜` 时浅拷贝迁移，常规 V2 校验零拷贝透传
   - `InventorySchema`：物品字典（`数量`、`描述`、`类型`）
   - `RelationSchema`：`好感度 (0~100, 默认20)`、`信任度 (0~100, 默认20)`、`亲密度 (0~100, 默认0)`、`_对主角的态度 (readonly)`、`关系定位`、`对主角的称呼`
   - `CharacterSchema`：`归属`、`性别`、`身份`、`经济状况`、`是否在场`、`所在地`、`当前活动`、`联系方式`、`外貌与声痕`、`当前穿着`、`身体状态`、`心情`、`携带物品`、`对主角关系`、`内心想法`、`收到赠礼`、可选 `性爱状态`/`私密资料`
   - `TriggerSchema`（`明线`/`暗线`触发器）、`ForeshadowSchema`（伏笔）、`ActiveCompanionSchema`（支线衔接状态）
3. **顶层根图式（`core/schema-builder.js`）**：
   - **核心二级域**：`_storyState`（`schema-builder.js` 默认 `_schemaVer: z.number().prefault(2)` 兼容老档，而 `plot-logic` 运行期已推进至 `_schemaVer: 4`；另含 `majorVerIdx`、`partIdx`、`isPostScript`、`activeCompanion` 等）、`指令`（含 `开启支线`/`退出支线`/`设置支线完成` 等）、`世界`（含 `NPC漂泊者`）、`玩家`（含 `贝币`、`债务`、只读 `_贝币账本`、`信物`、`资产`、`共鸣状态`、`物品栏`、`性爱状态`）、`角色`、`剧情`（含只读 `剧情显示`/`剧情权重`/`是否为后日谈`/`已完成支线`/`当前支线`，及 `主线进度`/`事件`/`分歧`/`约定`/`剧情触发器`/`伏笔`）
   - **顶层只读镜像**：`剧情权重`（与 `剧情.剧情权重` 同步，供世界书 EJS 读取）
   - **显式可选透传字段**：`插图系统`（`terminal` CG 图鉴解锁记录）、`_trans_prompt` / `_trans_depth` / `_backupContext`（`plot-logic` 章节过渡临时态），同时保留 `looseObject`/`.passthrough()` 兜底兼容
   - **V1 与旧支线键名自动迁移兜底**：根 `z.preprocess` 先调用 `needsFullV1Migration` / `migrateV1ToV2` 转换未迁移 V1 旧档，再通过 `migrateLegacyCompanionKeys` 无损迁移旧「伴星」字段名（`已完成伴星`/`当前伴星`/`开启伴星`/`退出伴星`/`设置伴星完成` → 正式「支线」键名）

---

## 3. 模块索引

- `index.js`：单例挂载、3 路 CDN 回退加载 `mvu_zod.js`、响应 `disposed` 的 `z` 轮询、Schema 注册与错误提示
- `core/primitives.js`：基础 coercer 与安全数值钳制原语
- `core/sub-schemas.js`：性爱/私密/物品/关系/角色/触发器/伏笔/支线子域 Schema
- `core/schema-builder.js`：装配 `buildWuwaMvuSchema(z)` 根图式与 V1 迁移守卫

---

## 4. 自检与验收项

- [x] `registerMvuSchema(schema)` 注册无报错，`__wuwa_varstruct_loaded__` 为 `true`
- [x] 3 路 CDN 回退 + 8s 超时可用，全失败或注册异常时弹出 `toastr.error`
- [x] `teardown()` 可立即中断进行中的 CDN 加载与 `z` 轮询
- [x] 兼容 `terminal`（`玩家.贝币` / `玩家._贝币账本` / `插图系统`）、`plot-logic`（`_trans_*` / `_backupContext`）与 V1 旧档迁移兜底

---

## 5. 关联单测

- `src_v2/tests/oracle-sidequest-adapt.test.mjs`（Schema 适配与神谕支线兼容）
- `src_v2/tests/pr-audit-fixes.test.mjs`（MVU 结构与回归修复校验）
