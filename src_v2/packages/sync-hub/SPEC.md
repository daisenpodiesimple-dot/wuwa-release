# `sync-hub`（云端同步中枢）— 功能契约与验收清单

> **模块定位**：V2 新增核心云端热更新同步脚本（对应角色卡内脚本 `云端同步.js`）
> **架构依据**：`ARCHITECTURE_V2.md §4.2` 与 `.zcode/plans/V2_SYNC_AND_OPENING_BLUEPRINT.md`

---

## 1. 跨模块契约、存储键与宿主接口

| 类别 | 键名 / 接口 | 说明与安全约束 |
|---|---|---|
| **全局防重入与外部调用句柄** | `__WUWA_V2_SYNC_HUB__` | 已在 `src_v2/shared/contracts/registry.js` 登记；暴露 `{ version, isSyncing, runSyncCheck }`，同时作为 R2 Loader `verifyToken` |
| **运行时单例销毁槽** | `__WUWA_V2_RUNTIME__['sync-hub']` | 热重载或卸载时幂等清理按钮监听与定时器 |
| **酒馆助手脚本按钮** | `🔄 检查云端更新` | 通过 `appendInexistentScriptButtons` + `getButtonEvent` + `eventOn` 暴露手动全量检查入口（联动全部 5 个外置 R2 Loader 脚本在线热重载 + 24 条官方正则 + 主世界书），并在启动时通过 `cleanupLegacyScriptButtons` 清理残留旧按钮 |
| **世界书内嵌版本印章条目** | `🔧[系统]世界书版本印章` | 位于主世界书内的禁用词条（`enabled: false`，0 Token 消耗），正文存储 JSON `{ "versionLabel": "丨vMMDD", "build": YYYYMMDDNN }`，新导 PNG 卡与云端世界书包同源盖章，防止新导卡误弹更新提示 |
| **正则版本缓存键** | `localStorage['wuwa_v2_sync_regex_hash']` | 记录上次成功同步的 `regex-manifest.json` SHA-256 哈希，未变动时 0 流量跳过 |
| **脚本树版本缓存键** | `localStorage['wuwa_v2_sync_script_trees_hash']` | 记录上次成功同步的 `script-trees-manifest.json` SHA-256 哈希，未变动且脚本数量齐全时 0 流量跳过 |
| **变量结构版本缓存键** | `localStorage['wuwa_v2_sync_var_schema_hash']` | 记录上次同步的 `变量结构.js` 哈希 |
| **世界书拒绝打扰记忆键** | `localStorage['wuwa_v2_declined_wb_build']` | 玩家点击「暂不更新」后记录对应 `cloud.build`，同一构建号不再自动弹窗打扰；手动点击按钮可随时唤起 |
| **自动更新总开关** | `localStorage['wuwa_v2_auto_update_disabled']` | 默认关闭禁用（即默认开启自动更新）；设为 `'1'` 时，5 个 R2 Loader 与云端开场白壳优先离线运行 IndexedDB 缓存，`sync-hub` 跳过进卡自动同步与按钮清理；手动检查更新时弹出防覆盖确认窗 |
| **世界书同步完成广播** | `CustomEvent('wuwa:worldbook-synced')` | 整本替换世界书成功后在宿主 `window.parent` 派发，`plot-logic` 监听后立即重扫 `✍️` 剧情章节树刷新 `WuWaShared.STORY_MAP` |

---

## 2. 核心功能与安全边界清单

1. **总控清单拉取（`v2-beta/release-manifest.json`）**：
   - 带超时控制（8s）与 `cache: 'no-store'`；网络异常时自动静默降级，绝不报错打断玩家正常聊天。
2. **全量官方正则静默同步（`core/regex-var-sync.js`）**：
   - 先调用 `isCharacterTavernRegexesEnabled()` 检查当前角色卡局部正则是否启用；
   - 拉取 `v2-beta/regex/regex-manifest.json`，校验 `schema === 'wuwa-regex-sync/v2'`；
   - 调用 `updateTavernRegexesWith(updater, { scope: 'character' })` 按官方固定 UUID（及 `scriptName` 兜底）增量更新或新增官方正则，并精准清理命中 `removed`（源自 `src_v2/tools/removed-regexes.json`）的已废弃官方正则；
   - **硬铁律**：**100% 强制保留玩家本地已有的 `disabled` 开关状态**（如 CG 图卡默认展开/收起二选一、杀八股开关等），且 **100% 原样保留未列入 `removed` 的玩家自建正则**。
2.5. **全量官方酒馆助手脚本树同步（`core/script-tree-sync.js`）**：
   - 拉取 `v2-beta/scripts/script-trees-manifest.json`，校验 `schema === 'wuwa-script-trees-sync/v2'`，执行切卡双锁（`getCurrentCharIdentity`）防止切换角色卡串台；
   - 调用 `updateScriptTreesWith(updater, { type: 'character' })` 按官方固定 UUID（及 `name` 兜底）增量新增缺失官方脚本、更新变更官方脚本（含 R2 Loader 壳与按钮定义），并精准清理命中 `removed`（源自 `src_v2/tools/removed-scripts.json`）的已废弃官方脚本（可选附带 `runtimeKey` 触发运行时 `teardown()`）；
   - **硬铁律**：**100% 强制保留玩家本地的脚本 `enabled` 开关、`data` 数据、自建文件夹与未列入 `removed` 的玩家自建脚本**。
3. **变量结构脚本静默同步（`core/regex-var-sync.js`）**：
   - 当 `release-manifest.json` 中 `varSchema.hash` 变更时，拉取云端 `var_schema.<shortHash>.js` 并校验 SHA-256，调用 `updateScriptTreesWith` 更新卡内 `变量结构` 脚本（保留 `enabled` 状态）。
4. **主世界书版本判定、更新公告弹窗与整本替换（`core/worldbook-sync.js`）**：
   - 读取当前角色卡绑定的主世界书（`getCharWorldbookNames('current').primary`，未绑定则回退检查 `WuWa World Info MVU`），解析 `🔧[系统]世界书版本印章` 中的整数 `localBuild`；
   - 自动检查时：仅当 `localBuild < cloud.build` 且未被 `wuwa_v2_declined_wb_build` 屏蔽时弹窗；若 `localBuild >= cloud.build` 则静默跳过；
   - 手动点击 `🔄 检查云端更新` 时：若存在新版则弹更新窗；若已是最新版，也提供「从云端重新覆盖修复当前世界书」确认窗；
   - 弹窗内容：通过 `SillyTavern.getContext().callGenericPopup` 展示本地版本 vs 云端版本、`WorldInfoWriter/UPDATE_NOTE.md` 生成的更新公告，以及**醒目红框备份警告**（提醒玩家先备份自行修改或新增的世界书词条）；
   - **防切卡串台双锁**：下载前与写入前两次比对 `getCurrentCharacterId()`，中途切卡立即中止；
   - **解码与完整性校验**：支持 `wuwa-b64-xor-v1` 轻量混淆包解码与 UTF-8 JSON `SHA-256` 完整性核验，防止残损数据破坏本地世界书；
   - **整本替换与自动绑定**：调用 `createOrReplaceWorldbook(targetBook, cloudEntries, { render: 'debounced' })` 一步整本替换；若当前角色卡尚未绑定主世界书，自动调用 `rebindCharWorldbooks('current', ...)` 完成绑定，并广播 `wuwa:worldbook-synced` 刷新剧情章节树。

---

## 3. 模块化文件划分（单文件全部 ≤ 250 行）

- `data/constants.js`：云端隔离前缀路径、存储键名、受管脚本 ID 与常量配置
- `core/host-bridge.js`：宿主窗口、TavernHelper 正则/世界书/脚本树/弹窗 API 跨 iframe 安全封装
- `core/codec-verify.js`：带超时网络请求、SHA-256 哈希校验、`wuwa-b64-xor-v1` 解码与世界书版本印章提取
- `core/regex-var-sync.js`：全量官方正则保留 `enabled` 增量同步器
- `core/script-tree-sync.js`：全量官方酒馆助手脚本树自动新增、增量更新与按废弃名单精准清理器
- `core/script-hot-sync.js`：联动全部 5 个 R2 Loader 脚本（变量结构、剧情控制台、世界书控制、终端、云端同步）在线比对哈希与热重载
- `core/worldbook-sync.js`：世界书版本比对、确认流、防切卡双锁与 `createOrReplaceWorldbook` 整本替换器
- `ui/popup-html.js`：更新公告与红框备份警告弹窗纯 HTML 渲染（零内联事件）
- `index.js`：运行时单例挂载、脚本按钮绑定与启动自动检查编排

---

## 4. 验收核验清单

- [ ] **[V1]** 新导最新角色卡时，本地世界书印章 `localBuild === cloud.build`，进卡不误弹世界书更新框
- [ ] **[V2]** 当云端 `build` 升高时自动弹出更新公告与红框备份警告；点「暂不更新」后刷新同版本不再重复弹窗；点 `🔄 检查云端更新` 可手动再次唤起
- [ ] **[V3]** 点「确认替换」后成功调用 `createOrReplaceWorldbook` 整本替换世界书，且 `plot-logic` 自动刷新 `WuWaShared.STORY_MAP`
- [ ] **[V4]** 正则更新时玩家本地手动切换的 `disabled` 开关与玩家自建正则 100% 保持不变
- [ ] **[V5]** 下载中途切换角色卡时触发后置角色锁，安全中止世界书覆盖
