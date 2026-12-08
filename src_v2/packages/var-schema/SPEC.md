# `var-schema`（变量结构）— 功能契约与等价重构验收清单

> **模块定位**：MVU 核心变量 Zod Schema 注册器（对应角色卡内脚本 `变量结构.js`，现升级为轻量 R2 Loader 热更新包）
> **对应正式版基准文件**：`WorldInfoWriter/备份_变量结构热更与底部按钮焕新_2026-12-01/脚本/变量结构.js`

---

## 1. 跨模块契约、全局标识与宿主接口（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 说明与重构铁律 |
|---|---|---|
| **MVU Schema 注册接口** | `registerMvuSchema(Schema)` | 动态加载自 `https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js`（先完成模块求值再构建 Schema，100% 保持与原静态 `import` 一致的求值时序） |
| **环境自检就绪标记** | `__wuwa_varstruct_loaded__ = true` | 已在 `src_v2/shared/contracts/registry.js` 登记；注册成功后同步挂载到 `globalThis`、`window`、`window.parent`、`window.top`，供开场大厅 9 项环境自检探测，同时作为 R2 Loader `verifyToken` |
| **运行时单例槽** | `__WUWA_V2_RUNTIME__['var-schema']` | 支持云端热更新时幂等重注册最新 Schema |
| **防盗守望哨兵** | `[834守望]` 实例 `SV` | 由 `src_v2/tools/build.mjs` 根据 `package.meta.json` 的 `"sentinelInstanceId": "SV"` 在打包阶段自动注入，与旧版 `变量结构.js` 完全一致 |

---

## 2. 核心 Schema 字段清单（100% 逐字段等价，零增删改）

1. **辅助图式**：
   - `smartBoolean`：兼容字符串 `'true'/'yes'/'1'`、数字 `1` 与布尔值的预处理布尔类型
   - `SexStatusSchema`：`是否正在性爱`、`高潮进度 (0~100)`、`高潮计数`、`_高潮次数上限 (5)`
   - `InventorySchema`：物品字典（`数量`、`描述`、`类型`）
   - `CharacterSchema`：`基础信息`、`是否在场`、`声痕位置`、`当前穿着`、`好感度 (0~100, 默认40)`、`_对主角的态度 (readonly)`、`额外信息`、`物品`、`性爱状态`、`私密资料`
   - `TriggerSchema`（明线/暗线触发器）与 `ForeshadowSchema`（伏笔）
2. **主图式 `Schema`**：
   - `_storyState`（含 `_schemaVer`、`activeCompanion`、`returnMain`、`_companionAutoUnlock`、`_companionMigrated`）、`指令`、`世界`、`玩家`、`角色`、`剧情`（含只读 `剧情显示`、`剧情权重`、`是否为后日谈`、`已完成伴星`、`当前伴星`）、顶层只读镜像 `剧情权重`
   - `剧情触发器` 与 `伏笔`、`root preprocess` V1 自动迁移兜底

---

## 3. 模块化文件划分

- `core/schema-builder.js`：纯函数 `buildWuwaMvuSchema(z)`，100% 等价复刻全部 Zod 图式定义
- `index.js`：动态加载 `mvu_zod.js`、构建并注册 Schema、发布 `__wuwa_varstruct_loaded__` 全局就绪标记

---

## 4. 验收清单

- [x] **[V1]** 卡内 `脚本/变量结构.js` 瘦身为 ~7.7 KB 的 V2 R2 Loader，启动正常弹出「变量结构加载成功（版本时间：…）」提示
- [x] **[V2]** `registerMvuSchema` 注册无报错，`__wuwa_varstruct_loaded__` 为 `true`，开场大厅环境自检绿灯通过
- [x] **[V3]** 点击「☁️ 检查云端更新」时可随其余 4 个脚本一并自动比对哈希并热重载最新 Schema
