# `src_v2/` — 鸣潮角色卡 V2 标准模块化工程目录

> **低上下文开发协议**：开工请先读 [`INDEX.md`](./INDEX.md)（L0 总路由）→ 仅跨包/`shared/`/事件/存储时读 [`MODULE_INDEX.md`](./MODULE_INDEX.md)（L1）→ 目标包 `INDEX.md` 与 `SPEC.md` → 按行号切片读码；完整架构规范见根目录 [`../ARCHITECTURE_V2.md`](../ARCHITECTURE_V2.md)。
>
> 本目录为仓库唯一源码真源（6 个脚本包 + 4 个正则包 = 10 个独立业务包），构建产物统一输出至根目录 `dist_r2/` 与 `dist_card/`，本目录内不存放任何构建产物。

## 常用命令（根目录执行）

```powershell
# 1. 一键本地全检（编译构建 + 严格索引与代码规范质检 + 全量单元测试）
npm run v2:check

# 2. 增删文件或变更导出后，刷新各层 INDEX.md 索引
npm run v2:index

# 3. 按关键词反查源码文件与行号
npm run v2:index:find -- <关键词>

# 4. 单独运行规范质检 / 编译 / 单元测试
npm run v2:verify
npm run v2:build
npm test

# 5. 导出可直接导入「酒馆助手」和「SillyTavern 正则」的 JSON 测试包（输出至 dist_card/tavern_import/）
npm run v2:export-th

# 6. 生成终端离线预览页（输出至 dist_card/terminal-preview.html）
npm run v2:preview
```

## 目录速览

- `INDEX.md`：L0 开发总入口（十包路由、禁全读黑名单、常用命令）
- `MODULE_INDEX.md`：L1 跨包契约大地图（`shared/` 导出、全局键、事件总线、持久化键与单测路由）
- `packages/`：10 个独立业务包（6 脚本 + 4 正则，每个包内含 `INDEX.md` 与 `SPEC.md`）
- `shared/`：公共底座（`contracts/` 跨包契约、`bridge/` 宿主桥接、`utils/` 通用工具、`migration/` V1 迁移）
- `tests/`：Node 原生单元测试（`npm test`）
- `tools/`：构建、索引生成、规范质检、预览构建与酒馆导入导出工具链
