# var-schema — 开发速查索引（L2）

## 1. 任务 → 文件路由与红线（详细契约见 [SPEC.md](./SPEC.md)）

| 我想改什么 | 目标文件 | 说明 |
|---|---|---|
| MVU 根结构 / `_storyState` / V1 迁移入口 | `core/schema-builder.js` | 调用 `shared/migration/v1-to-v2.js` 预处理 |
| 角色 / 关系 / 性爱 / 私密 / 触发器子域 | `core/sub-schemas.js` | 含 `是否经历初夜` 浅拷贝兼容逻辑 |
| 布尔/整数钳制与容错原语 | `core/primitives.js` | 复用 `shared/contracts/economy-constants.js` |
| CDN 拉取 `mvu_zod` / 单例挂载 / 就绪标记 | `index.js` | 发布 `__wuwa_varstruct_loaded__` |

> **关键红线**：`_schemaVer` 默认 `prefault(2)` 兼容老档，而 `plot-logic` 运行期已推进至 `_schemaVer: 4`；根图式保留 `插图系统`、`_trans_*`、`_backupContext` 透传，禁止剥离。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (4)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/primitives.js` (100L) | MVU V2 变量结构基础类型转换与边界钳制原语 | `coerceClampedInt:16, coerceSmartBoolean:30, coerceSmartNullableBoolean:46, createSchemaPrimitives:67` | shared:contracts/economy-constants |
| `core/schema-builder.js` (204L) | MVU V2 二级分类变量结构 Zod Schema 纯装配器（世界 … | `buildWuwaMvuSchema:16` | shared:migration/v1-to-v2,contracts/companion,contracts/economy-constants |
| `core/sub-schemas.js` (147L) | MVU V2 子域 Zod Schema（性爱状态 / 私密资料 / … | `createSubSchemas:13` | — |
| `index.js` (167L) | `var-schema`（变量结构）V2 主入口：多源 CDN 回退拉… | `resolveZodInstance:22, publishVarStructLoadedFlag:30, runOnDomReady:49, notifyLoadError:61, importWithTimeout:70, loadMvuZodWithFallback:82, bootVarSchema:105` | shared:contracts/registry,bridge/host · gk:WUWA_VARSTRUCT_LOADED |

### 关联单测
- `src_v2/tests/oracle-sidequest-adapt.test.mjs` (942L)
- `src_v2/tests/pr-audit-fixes.test.mjs` (316L)
- `src_v2/tests/sidequest-rename-migration.test.mjs` (637L)
<!-- AUTO-GEN:END -->
