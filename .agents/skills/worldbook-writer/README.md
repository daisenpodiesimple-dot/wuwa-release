# Worldbook Writer Skill（世界书全流程一条龙）

一套跨游戏通用的 SillyTavern 世界书（World Info / 角色书条目）写稿 Skill，覆盖**找资料 → 洗完整语料库 → 写条目 → 独立子代理写 Pro 性格 → 四层精准精修 → 脚本质检**完整流程。

支持四类世界书产物：
- **角色条目（Pro 标准版）**：YAML 结构化档案 +（可选）NSFW + 第一人称性格自述 + 四/五声部
- **角色条目（Lite 精简版）**：固定 8 模块、~2500 token 轻量档案 + 逐字日常原台词
- **主线 / 支线剧情条目**：分部事件大纲（`✍️`）+ 快速剧情梗概（`🎬️`）
- **普通世界观条目**：世界观、地区、地点、组织、怪物、物品、食物、NPC 及精准触发关键词

内置**鸣潮（Wuthering Waves）**三大官方资料站自动抓取脚本，同时也完全支持原神、崩铁、绝区零、明日方舟、动漫/小说或原创世界观。

---

## 安装方法

把解压出来的整个 `worldbook-writer` 文件夹放到你所用 AI 工具对应的 `skills/` 目录下即可自动识别：

| 你使用的工具 | 仅当前项目生效 | 全局所有项目生效 |
|---|---|---|
| **Antigravity** | `<项目根目录>/.agents/skills/worldbook-writer/` | `~/.gemini/config/skills/worldbook-writer/` |
| **Claude Code** | `<项目根目录>/.claude/skills/worldbook-writer/` | `~/.claude/skills/worldbook-writer/` |
| **Cursor** | `<项目根目录>/.cursor/skills/worldbook-writer/` | `~/.cursor/skills/worldbook-writer/` |
| **Codex** | `<项目根目录>/.agents/skills/worldbook-writer/` | `~/.codex/skills/worldbook-writer/` |

### 运行环境要求
- **Node.js ≥ 18**（仅用于运行 `scripts/` 下的三个零依赖脚本，无需 `npm install`）。
- **模型建议**：写 Pro 角色性格自述与四层精细改稿时，强烈建议选用擅长中文文字、长上下文指令遵循更好的高端模型（如 Claude 5.5 Opus、Gemini 4 Carbon 等）；GPT 系列、DeepSeek 等在中文细腻口吻和防 AI 味上容易发硬，仅建议在没有高端模型时作为替代。
- **可选文风插件**：本 Skill 已自带完整自包含的四层精修手册，**装完就能独立跑**。如果你的环境同时装了 `yokenken-editor`、`wenfengyouhua-hesitation`、`qu-ai-wei`，AI 会在成稿精修阶段自动优先联动调用它们。

---

## 日常怎么用

装好后直接用自然语言发指令就行，默认**全自动一条龙**跑完并汇总汇报：

- **写鸣潮角色 Pro 条目（全自动抓资料 + 写稿 + 精修）**
  > 「帮我写尤诺的 Pro 资料」
  > 「帮我写心月狐的资料，她在早期剧情里说话人叫『？？？』」
- **写其他游戏或原创角色**
  > 「我把 XX 的官方档案和剧情文本放到 `./参考资料/XX/` 了，帮我洗出语料库并写一份 Pro 条目」
  > 「帮我用崩铁官方 Wiki 查一下 XX 的资料，写一份 Lite 角色条目」
- **写主线剧情条目**
  > 「帮我抓取鸣潮『叶落无声』的任务剧本，写成剧情条目和梗概」
- **写世界观 / 组织 / 地点条目**
  > 「帮我写一个关于 XX 组织的普通世界书条目，配好触发关键词」
- **想在写性格前先审一下清单（切换半自动）**
  > 「帮我写 XX 的 Pro 资料，整理完性格行为清单后先停下来给我看一眼再派写稿」

---

## 目录一览

```text
worldbook-writer/
├── SKILL.md                           # Agent 主入口与全自动流水线
├── README.md                          # 本说明文档
├── references/
│   ├── data-collection.md             # 跨游戏资料采集、语料清洗与防编造规则
│   ├── character-guide.md             # 角色 Pro / Lite 格式、7 维行为清单与子代理调度
│   ├── pro-personality-writer.md      # 专供写稿子代理的正向指引（零禁词表干扰）
│   ├── story-guide.md                 # 剧情大纲与梗概撰写规范
│   ├── normal-entry-guide.md          # 普通世界观条目与触发关键词规范
│   ├── post-edit-guide.md             # 自包含四层精准精修手册（成稿后使用）
│   ├── audit-checklist.md             # 12 大类违规审核清单（成稿后使用）
│   ├── banned-words.md                # 禁词表与原台词豁免规则（成稿后使用）
│   └── adapters/
│       └── wuwa.md                    # 鸣潮数据源与专属字段适配说明
├── scripts/
│   ├── fetch-wuwa.mjs                 # 鸣潮三站官方资料/台词自动抓取脚本
│   ├── clean-corpus.mjs               # 跨游戏通用语料清洗脚本
│   └── check-entry.mjs                # 通用成稿自动质检脚本
└── examples/
    ├── character-pro-example.md       # Pro 角色条目完整范例
    └── character-lite-example.md      # Lite 角色条目精简范例
```

---

## 如何扩展其他游戏的数据源

如果你想给常玩的另一款游戏（如原神、崩铁、明日方舟、绝区零等）加自动采集规范：
1. 复制一份 `references/adapters/wuwa.md` 改成 `references/adapters/<你的游戏名>.md`，写清楚该游戏的核准官方资料站、核心能力字段名（如神之眼/命途/源石技艺）和主角名（如旅行者/开拓者/博士）；
2. 如果那个游戏有现成的文本站或 Wiki 导出文本，直接丢给 `scripts/clean-corpus.mjs` 洗出纯台词语料库即可，无需改任何核心写稿规则。
