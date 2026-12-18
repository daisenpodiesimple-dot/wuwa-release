# CLAUDE.md — V2 公共开发协作指南

> 唯一代码真源：`src_v2/`（10 个包：6 脚本 + 4 正则 + `shared/`）。**严禁修改 `src_v2/` 以外的目录或本地归档**；`packages/regex-status-bar/` 为空剥离壳，状态栏业务在 `packages/status-bar/`。

## 1. 强制四步低上下文读码协议

1. **定包（L0）**：先读 `src_v2/INDEX.md`，按十包路由表锁定目标包。
2. **跨包契约（L1）**：仅当改动涉及跨包、`src_v2/shared/`、全局事件或存储时，读 `src_v2/MODULE_INDEX.md`。
3. **包内索引（L2）**：读目标包 `src_v2/packages/<pkg>/INDEX.md` 与 `SPEC.md`。改 `terminal` 时**只允许**读 `terminal/INDEX.md` + 对应的 **1 张** `terminal/index/<domain>.md`。
4. **切片读码（L3）**：按索引自动区给出的精确行号，使用 `read_file(StartLine, EndLine)` 切片读码；查符号引用优先跑：
   - `npm run v2:index:find -- <关键词>`

## 2. 搜索限定与黑洞禁令

- **搜索限定**：所有搜索必须显式限定在 `src_v2/` 内；严禁根目录全量检索，严禁读取或搜索构建产物、归档目录与静态素材目录。
- **黑洞文件禁全读清单**（禁止整文件通读，必须先搜行号再切片读）：
  - 超大字典：`src_v2/packages/terminal/data/radio-curated-catalog.js`、`src_v2/packages/plot-logic/data/catalog.js`、`src_v2/packages/terminal/data/ai-prompts-data.js`
  - 压行 CSS：`src_v2/packages/terminal/ui/styles/{shell-chat,radio-now-playing,forum-detail}.css`
  - 合体模板：`src_v2/packages/terminal/ui/templates/{settings-views,panel}.html`
  - 大型预览脚本与聚合单测：`src_v2/tools/{build-terminal-preview,build-radio-preview,preview-mock-data}.mjs`、`src_v2/tests/{ui-p1-fixes,plot-trail-handoff-ui}.test.mjs`

## 3. 公开工程红线

1. **文件粒度**：单文件 ≤500 行（建议 150~350 行；仅 `package.meta.json` `allowLargeDataFiles` 声明的纯静态字典豁免）。
2. **零内联事件**：HTML 模板与 JS 拼接字符串严禁出现 `onclick=`、`onchange=` 等内联事件；统一走 `data-action` + `DisposableStore` 事件委托或 `addEventListener`。
3. **全局登记与幂等清理**：跨模块挂载到 `window` / `window.parent` 的属性须先在 `src_v2/shared/contracts/registry.js` 登记；脚本入口经 `mountSingletonRuntime` 挂载并支持幂等 `teardown()`。
4. **酒馆 / MVU 原生 API 优先**：凡已有原生能力（如 `Mvu` 原生 `<initvar>` 解析、`setChatMessages` 等），一律走原生接口，严禁手搓自定义解析器。
5. **静默启动原则**：正常加载、命中缓存或后台静默热更时严禁弹 `toastr`；仅回退缓存（`warning`）或加载报错（`error`）时才提示。
6. **正则与 iframe 规范**：
   - 占位符正则须锚定行首并吞尾（`/^\s*...[\s\S]*/`）；
   - `<script>` 内严禁出现明文 `【鸣潮封面】`、`[角色创建与故事开场]` 字面量，须用 `String.fromCharCode` 运行时构造，防止相邻正则二次截断；
   - `document.write()` 或内嵌大面板须保留 `<!DOCTYPE html>`、`img { max-width: 100%; height: auto; }`、`html, body { overflow: hidden !important; height: auto !important; }` 与 `frameElement[scrolling="no"]`，禁止嵌套滚轮。
7. **静态 UI 图标入库**：UI 图标等静态媒体须入库对应素材目录并通过 jsDelivr 引用，严禁塞 Base64 进脚本。
8. **文案审美**：界面文字克制直白、说人话；严禁中二病、自夸或暴露技术元数据（如禁写“连接泰缇斯终端”“离线缓存加速”“V2 CLOUD EDITION”等）。

## 4. 本地测试卡联调与提交前必跑命令

```bash
npm run v2:index   # 增删文件、导出或全局键后刷新自动索引
npm run v2:check   # 自动执行 v2:build && v2:verify -- --strict-index && npm test
npm run dev:build  # 编译本地测试卡（dev_card/card/）；若 dev:watch 已在 6620 端口运行会自动热推酒馆
npm run dev:push   # 编译并单次推送至本地测试卡 WuWa Solaris-3 MVU Dev（未开 watch 时用）
npm run dev:auto   # 自动监听 src_v2/ 重编并实时热同步到酒馆（端口 6620，详见 dev_card/README.md）
```

- 日常修改 `src_v2/` 后默认先通过 `dev:build` / `dev:push` / `dev:auto` 同步本地测试卡验收；若 6620 端口已有 `dev:watch` 运行，直接跑 `dev:build` 即可，勿重复启第二个 `watch`。
- 新增跨包契约或模块时同步更新 `src_v2/MODULE_INDEX.md`；提交 PR 时用 1~2 句面向玩家的大白话说明可见改动。
