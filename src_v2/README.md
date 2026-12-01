# `src_v2/` — 鸣潮角色卡 V2 标准模块化工程目录

> 开工前必读根目录 `ARCHITECTURE_V2.md`。
> 本目录与现网正式版（`scripts_src/`、`tavern_sync/`）完全物理隔离，R2 测试部署统一走 `v2-beta/` 前缀。

## 常用命令（根目录执行）

```powershell
# 1. 运行 V2 代码规范与防呆全量质检（行数红线、内联事件拦截、全局污染、HTML div 配平）
npm run v2:verify

# 2. 构建所有已启用的 V2 模块（产出至 src_v2/dist/）
npm run v2:build

# 2.5 构建并自动写入本地 tavern_sync（配合 watch 实时在本地酒馆实测）
npm run v2:sync

# 3. 构建单个模块（例：regex-feixun-phone）
node src_v2/tools/build.mjs regex-feixun-phone

# 4. 部署至 R2 测试环境（仅写 v2-beta/ 前缀，绝不触碰正式 scripts/）
npm run v2:deploy:beta
```

## 目录速览

- `tools/build.mjs`：统一构建器（支持 `kind: "script"` 脚本包与 `kind: "regex"` 正则包）
- `tools/verify.mjs`：自动化代码规范质检器
- `shared/contracts/`：跨模块接口契约（所有跨包/跨 iframe 联动插头唯一定义处）
- `shared/bridge/`：酒馆宿主窗口、存储、实例生命周期 `teardown` 与 TavernHelper API 桥接
- `shared/utils/`：HTML 转义、`DisposableStore` 清理器、`data-action` 事件委托工具
- `packages/`：各独立业务包（每个包必须先有 `SPEC.md` 再写业务代码）
- `dist/`：构建产物目录（已被 `.gitignore` 忽略）
