---
name: worldbook-writer
description: >-
  跨游戏通用的 SillyTavern 世界书（World Info / character_book）全流程一条龙写稿 Skill，重点涵盖角色条目（Pro 标准版与 Lite 精简版，含独立写稿子代理与四层精准精修）、主线/支线剧情大纲（✍️ 与 🎬️）以及普通世界观条目（地区、地点、组织、怪物、物品、食物、NPC），并内置鸣潮官方三站自动抓取脚本与通用语料清洗、质检脚本。当用户说「帮我写 XX 的资料」「写 XX 的 Pro/Lite 条目」「抓 XX 的官方资料和语料」「洗语料库」「把某段剧情写成世界书」「写一个地区/组织/世界观条目」时触发。
---

# Worldbook Writer（世界书全流程一条龙）

本 Skill 用于从「找资料 → 洗语料 → 写世界书条目 → 四层精准精修 → 自动质检」一条龙产出可直接导入 SillyTavern 角色书（`character_book`）的高质量条目。

适用于任意游戏、动漫、小说或原创世界观，内置**鸣潮（Wuthering Waves）**官方数据源自动抓取适配器与通用脚本。

---

## 一、默认执行原则（先看清再动手）

1. **默认全自动一条龙**：当用户说「帮我写 XX 的资料 / 帮我写 XX 的 Pro 条目 / 把某剧情写成条目」时，按流程一次性自动跑完「采集资料 → 清洗完整语料库 → 撰写条目 → 独立子代理写 Pro 性格 → 独立子代理四层精修 → 运行质检脚本 → 保存成品并汇总汇报」。
   - **只在以下情况暂停问用户**：查不到目标角色/剧情、官方材料严重缺失无法佐证、遇到影响全局走向的明显歧义，或用户明确说了「先让我看清单 / 先确认分部再写」。
2. **禁止编造，没线索就不写**：一切设定、经历、外貌和台词都必须来自核准官方资料或用户提供的原始素材。找不到的信息按「材料缺失」处理，直接省略该字段（不写 `未知` / `未公开` / `暂无`），最后在汇报里如实说明缺失项。
3. **纯角色扮演视角，零资料库腔**：世界书是给 AI 扮演用的，正文不得出现 `官方资料`、`立绘`、`实机`、`抽卡`、`CV`、`五星`、`语音里`、`原台词`、`旧条目` 等戏外元数据词（`近期记忆`/`近期经历` 中可使用版本锚点如 `v2.1`）。
4. **原台词边界分明**：语料库底本、剧情条目「必然触发台词/梗」、Lite「台词精选」必须逐字保留原文，不改写；Pro 性格自述与四声部基于完整干净语料贴合人设自然演绎。
5. **写稿与改稿严格分开（Pro 性格核心要求）**：
   - 写 Pro 性格（`<{角色名}_Personality>`）的 sub agent **只看正向指引 + 整理好的行为反应清单 + 简短基本事实 + 完整未抽样语料库**，不要把禁词表、违规审核清单、长篇个人经历或其他角色成品喂给它，也不要让它自己去搜工作区里的其他文件。
   - 成稿后再交给**独立的改稿与检查 sub agent** 做四层精准精修和红线清零。
6. **模型选型原则**：
   - Pro 性格写稿与四层精细改稿高度依赖文本语感、长文注意力和指令遵循能力，**优先选用当前环境最高档的擅长文字的高端模型**（例如 Claude 5.5 Opus、Gemini 4 Carbon 等；调用 sub agent 工具时选最高档如 `inherit` 或 `pro`，不要用轻量快模）。
   - GPT 系列、DeepSeek 及其他文字处理较弱的模型，仅在当前环境确实没有高端文本模型时作为下位替代，并在汇报里向用户说明。
7. **完整语料，不抽样**：两三万字的干净台词语料对现代模型完全可读，直接整份传给写稿 sub agent，不做随机抽样或强行删减（只做完全相同句的精准去重和元数据清理）。

---

## 二、工作目录约定（自动适配）

开工前先检查当前工作区是否已有 `WorldInfoWriter/` 目录，按所在环境自动落盘：

| 环境判断 | 资料与语料存放目录 | 成品输出目录 |
|---|---|---|
| 当前工作区存在 `WorldInfoWriter/` | `WorldInfoWriter/参考资料/{对象名}/` | `WorldInfoWriter/生成条目/`（或对应任务子目录） |
| 通用新工作区 | `./参考资料/{对象名}/` | `./生成条目/` |

**文件保护约定**：
- 用户放进来的原始素材文件（文件名不带 `_整理`、`_语料库`、`_官方档案`、`_汇编`、`_分析` 后缀）只读不改；
- 修改任何已有成品或草稿前，先在同目录留一份带 `.bak` 或时间戳的备份副本，不直接覆盖原稿（注意：不要在角色卡同步监听目录内放 `.bak` 临时文件）。

---

## 三、任务路由（第一步先判断类型，按需读取对应手册）

不要一次读完所有文档，按本次任务类型只读对应参考文件：

| 任务类型 | 典型触发说法 | 必读参考文件 |
|---|---|---|
| **角色条目（Pro / Lite）** | 帮我写 XX 的资料 / 写 XX 的 Pro 条目 / 写 XX 的 Lite | [references/data-collection.md](./references/data-collection.md) + [references/character-guide.md](./references/character-guide.md) |
| **Pro 性格写稿子代理** | 主代理派发 `<{角色名}_Personality>` 写稿时**专传给写稿子代理** | **仅传** [references/pro-personality-writer.md](./references/pro-personality-writer.md)（禁止传审核清单与禁词表） |
| **主线/支线剧情条目** | 把某版本主线写成剧情条目 / 写 ✍️ 和 🎬️ | [references/data-collection.md](./references/data-collection.md) + [references/story-guide.md](./references/story-guide.md) |
| **普通世界观条目** | 写地区/地点/组织/怪物/物品/食物/NPC 条目 | [references/data-collection.md](./references/data-collection.md) + [references/normal-entry-guide.md](./references/normal-entry-guide.md) |
| **成稿精修与审核子代理** | 成稿后派发改稿/检查子代理，或用户要求审稿/去 AI 味 | [references/post-edit-guide.md](./references/post-edit-guide.md) + [references/audit-checklist.md](./references/audit-checklist.md) + [references/banned-words.md](./references/banned-words.md) |
| **鸣潮数据源与专有规则** | 写鸣潮角色/剧情/设定，或用户未指定其他作品且位于鸣潮工作区 | [references/adapters/wuwa.md](./references/adapters/wuwa.md) |
| **对照格式范例** | 需要核对 Pro / Lite 实际排版结构时 | [examples/character-pro-example.md](./examples/character-pro-example.md) / [examples/character-lite-example.md](./examples/character-lite-example.md) |

---

## 四、角色 Pro 一条龙标准流水线（最常用路径）

当用户说「帮我写 XX 的资料」（未指定 Lite 时，角色默认确认是否写 Pro；若用户明确要 Pro 或直接要完整角色资料，按以下 6 步全自动推进）：

1. **步骤 1 · 收集官方资料与全量台词**
   - 鸣潮角色：直接运行自带零依赖采集脚本（相对本 Skill 根目录）：
     ```bash
     node <skill_dir>/scripts/fetch-wuwa.mjs character "<角色名>" --out "<资料目录>"
     ```
     脚本会自动从三大核准官方数据源拉取完整角色档案、异能力报告、角色故事、珍贵之物、全语音与全版本剧情台词，并输出 `{角色名}_官方档案.md` 与干净的全量 `{角色名}_语料库.md`。若该角色在剧情中曾用化名（如 `？？？`），可加 `--aliases "化名1,化名2"`。
   - 其他游戏/原创角色：读取用户提供的文件，或按 [references/data-collection.md](./references/data-collection.md) 抓取指定官方 Wiki / 文本库，再运行清洗脚本生成纯台词语料库：
     ```bash
     node <skill_dir>/scripts/clean-corpus.mjs --input "<原始文件1>" "<原始文件2>" --speaker "<角色名,别名>" --out "<资料目录>/<角色名>_语料库.md"
     ```
   - 外貌细节尽量结合官方立绘画面核对，避免仅靠文字猜测衣着配色或左右饰品位置。

2. **步骤 2 · 梳理时间线并写前半段档案（YAML + 可选 NSFW）**
   - 先在脑中或分析草稿里把零碎角色故事与剧情按**严格时间先后**排顺，理清「起因 → 行动 → 结果」。
   - 按 [references/character-guide.md](./references/character-guide.md) 写出完整的角色 YAML 档案（`基本信息`、`核心能力`、`外貌`、`个人喜好`、`个人经历`、`近期记忆`、`人际牵绊`），以及（若用户/当前项目需要）`<{角色名}_NSFW>` 模块。

3. **步骤 3 · 提炼「性格与行为反应清单」与「基本事实摘要」**
   - 基于步骤 1 的全部资料与语料，整理出面向写稿子代理的三份干净输入（均不带「官方」「推断」等来源标签，不塞入长篇生平）：
     1. **7 维度「性格与行为反应清单」**（夸赞感谢 / 批评刁难 / 困难突发 / 下意识动作习惯 / 口癖停顿与找补 / 处理问题方式 / 对待不同人的反差），每条落到具体行为和场景，另附 3～5 条一句话性格成因；
     2. **「基本事实摘要」**（不超过 10 行：姓名、公开身份、当前状态、核心关系人物称呼与态度、暂不外泄的秘密边界）；
     3. **完整干净语料库** `{角色名}_语料库.md` 的绝对路径（整份全量，不抽样）。

4. **步骤 4 · 派发独立的「写稿 sub agent」（只写 `<{角色名}_Personality>`）**
   - 选用高端文本模型档位（如 `inherit` / `pro`），新建独立上下文的子代理。
   - 只把以下 4 样东西一次性交给它，并在任务说明中明确要求**不要读取、搜索或打开工作区里的其他任何文件**：
     1. [references/pro-personality-writer.md](./references/pro-personality-writer.md) 的完整内容（或仅让它读这一份正向指引）；
     2. 步骤 3 整理好的「性格与行为反应清单」；
     3. 步骤 3 整理好的「基本事实摘要」；
     4. 完整干净的 `{角色名}_语料库.md`。
   - 拿到它输出的完整 `<{角色名}_Personality> ... </{角色名}_Personality>` 正文，拼入整篇角色条目初稿。

5. **步骤 5 · 派发独立的「改稿与检查 sub agent」（四层精准精修）**
   - 选用高端文本模型档位，把完整角色条目初稿 + 原语料库路径（用于保护角色原口癖不被洗平）+ 三份成稿检查手册（[references/post-edit-guide.md](./references/post-edit-guide.md)、[references/audit-checklist.md](./references/audit-checklist.md)、[references/banned-words.md](./references/banned-words.md)）交给独立改稿子代理。
   - 若当前环境已安装 `yokenken-editor`、`wenfengyouhua-hesitation`、`qu-ai-wei` 三个文风 Skill，改稿子代理优先调用对应原 Skill 执行第 2、3、4 层；未安装时直接按 `post-edit-guide.md` 内置规则逐层精修。
   - 按四层顺序改透并复核：
     - 第 1 层：结构完整、7 维行为落地、自述不复读个人经历、主角人称与视角一致、无舞台旁白括号、四声部各自成立、12 大类违规扫雷；
     - 第 2 层：九种空洞变体与复调八股清零；
     - 第 3 层：H1–H9 犹疑与口吻校准、去报告腔、补足自然口语尾巴词与舒缓词、作者声部内化；
     - 第 4 层：简体中文去 AI 味、禁词表清零、0 破折号 `——`，同时对照语料库守住角色原本的口癖和节奏。

6. **步骤 6 · 自动质检脚本验收与汇报交付**
   - 将精修后的最终稿写入目标成品路径，并运行自动质检脚本：
     ```bash
     node <skill_dir>/scripts/check-entry.mjs "<成品文件路径>" --type pro
     ```
   - 质检脚本报错则立即修正再跑，直到 0 违规通过。
   - 向用户一次性汇报：成品路径、资料与语料库路径、采集来源与数据量、未能核实而省略的缺料项、四层精修主要改动点以及脚本质检结果。

---

## 五、其他三类条目速查路径

- **角色 Lite（~2500 token 精简卡）**：跑步骤 1 抓资料与洗语料 → 按 [references/character-guide.md](./references/character-guide.md) 写固定 8 模块（不写 `说话方式`、`交互要点` 注水项，`台词精选` 选 8～10 句逐字日常原台词）→ 派独立检查子代理按 `audit-checklist.md` + `post-edit-guide.md`（去空洞/去 AI 味）+ `banned-words.md` 盲读精修 → 跑 `check-entry.mjs --type lite` 验收交付。
- **主线/支线剧情（✍️ + 🎬️）**：收集原台词（鸣潮可用 `fetch-wuwa.mjs story "<任务名>"`）+ 可选 ASR / 解说 → 按 [references/story-guide.md](./references/story-guide.md) 补全原台词、正序理顺时间线、自动按篇幅分部写出各 `P{N}.md` 与梗概 `v{版本}_梗概.md` → 过空洞变体、禁词表与 0 破折号 → 跑 `check-entry.mjs --type story` 验收交付。
- **普通世界观条目**：收集设定资料 → 按 [references/normal-entry-guide.md](./references/normal-entry-guide.md) 选定 XML 类型与 Markdown 写法（设定档案式 / 清单式 / NPC 档案式）并配好精准触发关键词（`keys`）→ 去空洞与禁词检查 → 跑 `check-entry.mjs --type normal` 验收交付。

---

## 六、内置脚本速查

三个脚本均只需 **Node.js ≥ 18**，零第三方依赖：

| 脚本 | 用途 | 常用命令 |
|---|---|---|
| `scripts/fetch-wuwa.mjs` | 鸣潮三站官方资料与全量台词自动采集 | `node scripts/fetch-wuwa.mjs character "角色名" --out "./参考资料/角色名"`<br>`node scripts/fetch-wuwa.mjs story "任务名" --out "./参考资料/剧情名"`<br>`node scripts/fetch-wuwa.mjs search "关键词"` |
| `scripts/clean-corpus.mjs` | 跨游戏通用台词语料清洗（去元数据、全量不抽样） | `node scripts/clean-corpus.mjs --input file1.txt file2.txt --speaker "角色名,别名" --out "./参考资料/角色名/角色名_语料库.md"` |
| `scripts/check-entry.mjs` | 通用成稿质检（禁词/破折号/元数据/标签/引号/体量） | `node scripts/check-entry.mjs "./生成条目/角色名_Pro.md" --type pro` |
