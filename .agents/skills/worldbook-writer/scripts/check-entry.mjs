#!/usr/bin/env node
/**
 * 跨游戏通用世界书成稿自动质检脚本（零依赖，需 Node.js >= 18）
 * 检查项目：
 *   1. 0 破折号（——）
 *   2. 禁词表绝对禁词 / 禁用句式 / 禁用比喻 / 禁用动作 / 语气形容（自动豁免逐字原台词区块）
 *   3. 资料库元数据与戏外词泄露（未公开/未知/官方资料/立绘/CV 等）
 *   4. XML 标签闭合配对
 *   5. 直角引号「」/『』配对与嵌套检查
 *   6. 按条目类型（pro / lite / story / normal）做专项结构与体量检查
 *
 * 用法：
 *   node check-entry.mjs <成品文件.md> [--type pro|lite|story|normal]
 */

import fs from 'node:fs';
import path from 'node:path';

const ABSOLUTE_BANNED = [
  '共犯', '极其', '一丝', '一抹', '四肢百骸', '不易察觉', '生理性', '虔诚',
  '沙哑', '嘶哑', '磁性', '指节泛白', '骨节发白', '不容质疑', '不容置疑',
  '不容拒绝', '不容抗拒', '不容错辨', '高亢', '尖叫', '狂热', '凄厉', '惨叫',
  '甬道', '弓起', '反弓', '溺水', '浮木', '神明', '绝望', '恶劣', '禁忌',
  '戏谑', '精确', '精密', '水光潋滟', '细若蚊呐', '几不可查', '几不可闻',
  '微不可察', '难以察觉', '若有若无', '揉入骨血', '薄茧', '献祭', '祭品',
  '心湖', '小猫爪子', '小兽', '幼兽', '巨兽', '机械', '机器', '机器人',
  '玩偶', '提线木偶', '手术刀', '雕塑', '精心雕琢', '艺术品', '刀子',
  '淬毒', '拉满的弓', '拉满之弓', '推了推不存在的眼镜', '野兽般', '惩罚性',
];

const BANNED_REGEXES = [
  { name: '禁用句式(不是…而是…)', re: /不是[^，。！？\n]{1,24}而是/g },
  { name: '禁用句式(不是因为…而…)', re: /不是因为[^，。！？\n]{1,24}而/g },
  { name: '禁用句式(不仅…更…)', re: /不仅[^，。！？\n]{1,24}更/g },
  { name: '禁用句式(并非…而…)', re: /并非[^，。！？\n]{1,24}而/g },
  { name: '禁用句式(与其说…不如说…)', re: /与其说[^，。！？\n]{1,24}不如说/g },
  { name: '禁用动作(手指泛白/画圈)', re: /(?:指尖|指节|指甲|手指|手掌|拳头|关节)[^，。！？\n]{0,6}(?:泛白|发白|画圈|研磨)/g },
  { name: '禁用动作(嘴角弧度)', re: /嘴角[^，。！？\n]{0,8}弧度/g },
  { name: '禁用动作(弓起身体)', re: /(?:弓起|反弓)[^，。！？\n]{0,6}(?:身体|腰|背|脊椎)/g },
  { name: '禁用表达(语气形容)', re: /语气(?:冰冷|温柔|平静|冷淡|轻柔|沉重|严肃|低沉|冷漠|温和|柔和|凝重|笃定|坚定|轻快|散漫|慵懒|疲惫|无奈|讥讽|嘲讽|克制|客气|疏离|强硬|锋利|欢快|得意|兴奋)/g },
  { name: '禁用表达(石子涟漪)', re: /(?:石子[^，。！？\n]{0,10}涟漪|涟漪[^，。！？\n]{0,6}泛起)/g },
];

const METADATA_LEAKS = [
  { name: '戏外/占位词', re: /(?:未公开|未提及|未明确|暂无|不详|待考|待补充|官方资料|官方档案|旧条目|旧称|资料库|角色故事|语音里|原台词|抽卡|实机|立绘|配音)/g },
  { name: '未知占位词', re: /(?:[:：]\s*未知\b|年龄[:：]\s*未知|生日[:：]\s*未知)/g },
  { name: '草稿标注残留', re: /【(?:官方|推断|待确认|存疑)】|\bTODO\b/g },
  { name: '戏外CV/星级', re: /(?<![A-Za-z])CV(?![A-Za-z])|(?:五星|四星)(?!好评)/g },
];

const HESITATION_CLICHES = [
  { name: 'H6否肯式情绪解释', re: /不是不[^，。！？\n]{1,10}[，,]?\s*是不/g },
  { name: 'H7二选一情绪摘要', re: /不知道该[^，。！？\n]{1,8}还是该/g },
  { name: 'H8瞬时反应摘要', re: /(?:愣了一下|怔了一瞬|顿了顿|一时没反应过来)/g },
  { name: 'H9抽象复杂感摘要', re: /(?:心情很复杂|说不上来什么感觉|很难形容那种感觉)/g },
];

function parseArgs(argv) {
  const file = argv[0];
  let type = 'auto';
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--type' && argv[i + 1]) type = argv[++i].toLowerCase();
  }
  return { file, type };
}

function estimateTokens(text) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const nonSpace = text.replace(/\s+/g, '').length;
  const other = Math.max(0, nonSpace - cjk);
  return Math.round(cjk * 1.15 + other * 0.45);
}

function detectType(text) {
  if (/_Personality>/.test(text)) return 'pro';
  if (/<Character_Lite_/.test(text) || /^\s*台词精选:/m.test(text)) return 'lite';
  if (/<Story_v/.test(text)) return 'story';
  return 'normal';
}

function checkBrackets(line) {
  const issues = [];
  let depth1 = 0;
  let depth2 = 0;
  for (const ch of line) {
    if (ch === '「') {
      if (depth1 > 0) issues.push('直角引号「」内层嵌套应改用双直角引号『』');
      depth1++;
    } else if (ch === '」') {
      depth1--;
      if (depth1 < 0) issues.push('出现多余的闭引号」');
    } else if (ch === '『') {
      depth2++;
    } else if (ch === '』') {
      depth2--;
      if (depth2 < 0) issues.push('出现多余的双闭引号』');
    }
  }
  if (depth1 > 0) issues.push('直角引号「未闭合');
  if (depth2 > 0) issues.push('双直角引号『未闭合');
  return [...new Set(issues)];
}

function checkXmlBalance(lines) {
  const stack = [];
  const errors = [];
  const tagRe = /<(\/?)([A-Za-z\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]*)>/g;
  lines.forEach((rawLine, idx) => {
    // 剔除 EJS 语法
    const line = rawLine.replace(/<%[\s\S]*?%>/g, '');
    for (const m of line.matchAll(tagRe)) {
      const isClose = m[1] === '/';
      const name = m[2];
      if (!isClose) {
        stack.push({ name, line: idx + 1 });
      } else {
        if (!stack.length || stack[stack.length - 1].name !== name) {
          errors.push(`L${idx + 1} [XML标签] 闭合标签 </${name}> 与当前未闭合标签不匹配`);
        } else {
          stack.pop();
        }
      }
    }
  });
  for (const unclosed of stack) {
    errors.push(`L${unclosed.line} [XML标签] 开始标签 <${unclosed.name}> 未闭合`);
  }
  return errors;
}

const { file, type: argType } = parseArgs(process.argv.slice(2));
if (!file) {
  console.log('用法：node check-entry.mjs <成品文件.md> [--type pro|lite|story|normal]');
  process.exit(1);
}

const abs = path.resolve(file);
if (!fs.existsSync(abs)) {
  console.error(`找不到文件: ${abs}`);
  process.exit(1);
}

const fullText = fs.readFileSync(abs, 'utf8');
const allLines = fullText.split(/\r?\n/);

// 跳过范例文件头部说明（直到第一个正式 XML 标签或“条目名称:”为止）
let bodyStartIdx = allLines.findIndex(l => /^<[A-Za-z\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]*>/.test(l.trim()));
if (bodyStartIdx < 0) bodyStartIdx = 0;

const bodyLines = allLines.slice(bodyStartIdx);
const bodyText = bodyLines.join('\n');
const type = argType === 'auto' ? detectType(bodyText) : argType;

const errors = [];
const warnings = [];

// 状态追踪：是否处于逐字原台词豁免区、性格区、自述区
let inQuoteExempt = false;
let inLitePersonality = false;
let inProSelfStatement = false;
let inProPersonality = false;
let selfStatementChars = 0;
let personalityChars = 0;

for (let i = 0; i < bodyLines.length; i++) {
  const lineNo = bodyStartIdx + i + 1;
  const line = bodyLines[i];
  const trimmed = line.trim();

  // 更新区段状态
  if (/^台词精选:\s*$/.test(trimmed) || /^-\s*必然触发台词\/梗：/.test(trimmed)) {
    inQuoteExempt = true;
  } else if (inQuoteExempt) {
    if (/^<\/|^[A-Za-z\u4e00-\u9fff_]+:\s*$|^---$|^::|^>|^-\s*(?:描写重点|伏笔)/.test(trimmed)) {
      inQuoteExempt = false;
    }
  }

  if (type === 'lite') {
    if (/^性格:\s*$/.test(trimmed)) inLitePersonality = true;
    else if (inLitePersonality && /^[^\s-][^:：]*:\s*$/.test(trimmed)) inLitePersonality = false;
  }

  if (/<[^/][^>]*_Personality>/.test(trimmed)) inProPersonality = true;
  if (/<\/[^>]*_Personality>/.test(trimmed)) { inProPersonality = false; inProSelfStatement = false; }
  if (inProPersonality && /^###\s+.*性格自述/.test(trimmed)) inProSelfStatement = true;
  else if (inProSelfStatement && (/^---$/.test(trimmed) || /^###\s+声部/.test(trimmed))) inProSelfStatement = false;

  if (inProSelfStatement && !/^###/.test(trimmed)) selfStatementChars += trimmed.length;
  if (inProPersonality && !/^<\/?/.test(trimmed)) personalityChars += trimmed.length;

  // 忽略纯 EJS 控制行
  if (/^<%[\s\S]*%>$/.test(trimmed)) continue;

  // 1. 引号检查（全篇均检，原台词也应配对闭合）
  for (const bi of checkBrackets(line)) {
    errors.push(`L${lineNo} [引号配对] ${bi} -> ${trimmed.slice(0, 60)}`);
  }

  // 2. 元数据泄露检查（非豁免区）
  if (!inQuoteExempt) {
    for (const rule of METADATA_LEAKS) {
      const m = line.match(rule.re);
      if (m) errors.push(`L${lineNo} [${rule.name}] 命中「${m.join(' / ')}」 -> ${trimmed.slice(0, 60)}`);
    }
  }

  // 3. 破折号检查（逐字原台词豁免）
  if (!inQuoteExempt && line.includes('——')) {
    errors.push(`L${lineNo} [破折号] 正文不得出现破折号「——」 -> ${trimmed.slice(0, 60)}`);
  }

  // 4. 禁词表检查（逐字原台词豁免）
  if (!inQuoteExempt) {
    for (const w of ABSOLUTE_BANNED) {
      if (line.includes(w)) {
        errors.push(`L${lineNo} [绝对禁词] 命中「${w}」 -> ${trimmed.slice(0, 60)}`);
      }
    }
    for (const r of BANNED_REGEXES) {
      const m = line.match(r.re);
      if (m) errors.push(`L${lineNo} [${r.name}] 命中「${m[0]}」 -> ${trimmed.slice(0, 60)}`);
    }
  }

  // 5. Lite 专项检查
  if (type === 'lite') {
    if (/^\s*(?:说话方式|交互要点):\s*$/.test(line)) {
      errors.push(`L${lineNo} [Lite结构] 禁止单列注水模块「${trimmed}」`);
    }
    if (inLitePersonality && /^\s*-\s*[^，。！？\s]{2,14}：/.test(line)) {
      errors.push(`L${lineNo} [Lite性格] 禁止使用「短语：」冒号标签体 -> ${trimmed.slice(0, 60)}`);
    }
  }

  // 6. Pro 性格专项检查
  if (inProPersonality && !inQuoteExempt) {
    for (const h of HESITATION_CLICHES) {
      const m = line.match(h.re);
      if (m) warnings.push(`L${lineNo} [${h.name}] 建议改写「${m[0]}」 -> ${trimmed.slice(0, 60)}`);
    }
  }
  if (inProSelfStatement) {
    const stage = line.match(/[（(][^）)]{1,14}(?:笑|叹|顿|低头|抬头|移开视线|沉默|摇了摇头|摊手|耸肩|转身)[^）)]{0,10}[）)]/);
    if (stage) {
      warnings.push(`L${lineNo} [自述舞台旁白] 第一人称自述建议把动作融进话里，去掉旁白括号「${stage[0]}」`);
    }
  }
}

// 7. XML 标签闭合检查
errors.push(...checkXmlBalance(bodyLines));

// 8. 体量统计与提醒
const nonSpaceChars = bodyText.replace(/\s+/g, '').length;
const estTokens = estimateTokens(bodyText);

if (type === 'pro') {
  if (selfStatementChars > 1550) warnings.push(`[Pro篇幅] 性格自述约 ${selfStatementChars} 字，超出 1500 字目标`);
  if (personalityChars > 3100) warnings.push(`[Pro篇幅] Personality 整体约 ${personalityChars} 字，超出 3000 字目标`);
} else if (type === 'lite') {
  if (estTokens > 2650) warnings.push(`[Lite体量] 估算约 ${estTokens} token，超出 2600 token 上限`);
  else if (estTokens < 1800) warnings.push(`[Lite体量] 估算约 ${estTokens} token，偏短（目标 2100~2600 token）`);
} else if (type === 'story') {
  if (/<Story_v[^>]*_Brief>/.test(bodyText)) {
    if (nonSpaceChars < 1200 || nonSpaceChars > 1800) warnings.push(`[剧情梗概篇幅] 非空白 ${nonSpaceChars} 字（目标 1300~1700 字）`);
  } else {
    if (nonSpaceChars < 3500 || nonSpaceChars > 5500) warnings.push(`[剧情Part篇幅] 非空白 ${nonSpaceChars} 字（目标 4000~5000 字）`);
  }
}

console.log(`=== 世界书质检报告 ===`);
console.log(`文件: ${path.basename(abs)}`);
console.log(`类型: ${type} | 非空白字数: ${nonSpaceChars} | 估算 token: ${estTokens}`);
if (type === 'pro') console.log(`Pro 性格统计: 自述 ${selfStatementChars} 字 | Personality 合计 ${personalityChars} 字`);
console.log(`结果: ${errors.length === 0 ? 'PASS' : 'FAIL'}（错误 ${errors.length} 项，提醒 ${warnings.length} 项）`);

if (errors.length) {
  console.log('\n[错误 — 必须修正]');
  for (const e of errors) console.log('  - ' + e);
}
if (warnings.length) {
  console.log('\n[提醒 — 建议核查]');
  for (const w of warnings) console.log('  - ' + w);
}

process.exit(errors.length === 0 ? 0 : 1);
