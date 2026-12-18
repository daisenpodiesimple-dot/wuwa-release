/**
 * @file bounty-helpers.js
 * @description 地区委托提示词拼装、JSON 解析校验与生成结果规范化纯函数
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import {
  BOUNTY_COT_PROMPT,
  BOUNTY_FORMAT_LOCK,
  BOUNTY_RULE_PROMPT,
} from '../data/bounty-prompts.js';
import { getDisplayName } from './time-quote.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import { extractJsonObject, requestAiJson } from './services/ai-client.js';
import {
  buildCustomApiOption,
  getFeixunFrontPrompts,
  shouldStreamCustomApi,
} from './ai-generate.js';
import {
  buildBountyPoolPromptLines,
  buildBountyThinkingMessages,
  resolveBountyIssuerMeta,
} from './bounty-planner.js';

const REGION_ID_PREFIX_MAP = {
  huanglong: 'JZ',
  rinascita: 'LG',
  lahai: 'XJ',
  blackshores: 'BS',
  roaming: 'SL',
};

/**
 * 从 AI 原始文本中提取地区委托 JSON 对象（复用 ai-client 统一提取器）
 * @param {string} rawText
 * @returns {Record<string, any> | null}
 */
export const extractBountyJson = (rawText) => extractJsonObject(rawText);

/**
 * 校验 AI 返回的委托对象与 4 阶段大纲是否完整
 * @param {unknown} obj
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateGeneratedBountyPayload(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.bounties) || obj.bounties.length === 0) {
    return { valid: false, reason: '委托 JSON 格式解析失败' };
  }
  const missingOutline = obj.bounties.some(
    (b) =>
      !String(b?.outline?.truth || '').trim() ||
      !Array.isArray(b?.outline?.stages) ||
      b.outline.stages.filter((s) => s && (s.name || s.goal)).length < 3
  );
  if (missingOutline) {
    return { valid: false, reason: '委托缺少 outline 大纲或 4 阶段规划' };
  }
  return { valid: true };
}

/**
 * 组装委托生成任务的用户提示词
 * @param {{ ctx: any, count: number, sampledKeywords: string[], poolInfo: any, gameTime: string }} params
 * @returns {string}
 */
export function buildBountyUserPrompt({ ctx, count, sampledKeywords, poolInfo, gameTime }) {
  return [
    '【独立任务 - 生成《鸣潮》地区公告板委托】',
    `当前游戏时间：${gameTime}`,
    `目标地点：${ctx.exactLocation}（所属区域：${ctx.regionName}）`,
    sampledKeywords.length > 0 ? `本次地区风物与异境参考关键词（可选取材）：${sampledKeywords.join('、')}` : '',
    `请生成 ${count} 条差异化当地委托 + 1~2 条贴合风土的简短当地告示（可自然包含 1 条心之集域错位、小型索诺拉或跨区异境单）。`,
    '',
    buildBountyPoolPromptLines(poolInfo, count),
    '',
    '请先严格完成前文 <cot> 中的 8 个构思问题（4 阶段展开 + 合理定价与实物奖励），每条委托对象内必须保留完整的 outline（truth 与 4 步 stages），最后只输出单个合法 JSON 对象：',
    '{"notices":["当地简讯1"],"bounties":[{"title":"简洁委托名","issuerName":"署名","issuerKey":"","location":"具体子地点","summary":"委托人口吻写的60~120字说明","delivery":"明确交付与验收方式","reward":120000,"bonusItems":[{"target":"inventory","name":"物品或声骸名","category":"声骸","qty":1,"desc":"简洁外观与用途"}],"outline":{"truth":"真实原委与来龙去脉","stages":[{"step":1,"name":"初探与疑点","goal":"到场看到的表面状况与不对劲"},{"step":2,"name":"查证与碰撞","goal":"顺线索发现的矛盾证词或异常"},{"step":3,"name":"波折与揭底","goal":"突发状况或对质揭开真相"},{"step":4,"name":"抉择与余波","goal":"2~3条处理路线与收场影响"}]}}]}',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 组装地区委托生成请求的完整 `callFeixunGenerateRaw` 配置
 */
export function buildBountyGenerateConfig({ taskId, prompt, injects, batchProBlock }) {
  return {
    generation_id: taskId,
    should_silence: true,
    should_stream: shouldStreamCustomApi(),
    custom_api: buildCustomApiOption(),
    max_chat_history: 16,
    user_input: prompt,
    injects,
    _wuwa_preset_meta: { taskKind: 'bounty', staticBlocks: batchProBlock ? [batchProBlock] : [] },
    ordered_prompts: [
      ...getFeixunFrontPrompts(),
      'world_info_before',
      'persona_description',
      'char_description',
      'world_info_after',
      ...(batchProBlock ? [{ role: 'system', content: batchProBlock, _wuwaContext: true }] : []),
      'chat_history',
      { role: 'user', content: BOUNTY_FORMAT_LOCK },
      { role: 'system', content: BOUNTY_RULE_PROMPT },
      { role: 'system', content: BOUNTY_COT_PROMPT },
      'user_input',
      ...buildBountyThinkingMessages(),
    ],
  };
}

function normalizeBonusItems(rawBonus) {
  if (!Array.isArray(rawBonus)) return [];
  return rawBonus
    .filter((it) => it && it.name)
    .slice(0, 2)
    .map((it) => ({
      target: it.target === 'asset' ? 'asset' : 'inventory',
      name: String(it.name || '').trim().slice(0, 32),
      category: String(it.category || '杂物').trim() || '杂物',
      qty: Math.max(1, Math.round(Number(it.qty) || 1)),
      desc: String(it.desc || '').trim().slice(0, 48),
    }))
    .filter((it) => it.name);
}

/**
 * 将 AI 返回的委托列表规范化为标准存档结构
 */
export function normalizeGeneratedBounties(rawBounties, { count, ctx, poolInfo, createdAt }) {
  const idPrefix = REGION_ID_PREFIX_MAP[ctx.regionId] || 'SL';
  const seqBase = Math.floor(100 + Math.random() * 800);
  return (Array.isArray(rawBounties) ? rawBounties : []).slice(0, count).map((b, idx) => {
    const issuerMeta = resolveBountyIssuerMeta(b, poolInfo);
    const reward = Math.max(10000, Math.round(Number(b.reward) || 60000));
    const rawStages = Array.isArray(b.outline?.stages) ? b.outline.stages : [];
    const stages = rawStages
      .filter((s) => s && (s.name || s.goal))
      .slice(0, 4)
      .map((s, sIdx) => ({
        step: Number(s.step) || sIdx + 1,
        name: String(s.name || `阶段${sIdx + 1}`).trim().slice(0, 24),
        goal: String(s.goal || '').trim(),
      }));
    return {
      id: `${idPrefix}-${seqBase + idx}`,
      regionId: ctx.regionId,
      regionName: ctx.regionName,
      location: String(b.location || ctx.exactLocation).trim(),
      title: String(b.title || '当地委托').trim().slice(0, 28),
      issuerName: String(
        b.issuerName || (issuerMeta.issuerCharKey ? getDisplayName(issuerMeta.issuerCharKey) : '当地委托人')
      ).trim(),
      issuerType: issuerMeta.issuerType,
      issuerCharKey: issuerMeta.issuerCharKey,
      spoilerGuard: Boolean(issuerMeta.spoilerGuard),
      summary: String(b.summary || '').trim(),
      delivery: String(b.delivery || '完成后向委托人或终端确认交付').trim(),
      reward,
      bonusItems: normalizeBonusItems(b.bonusItems),
      outline: {
        truth: String(b.outline?.truth || '常规本地委托，不涉及重大主线危机。').trim(),
        stages,
        twist: String(b.outline?.twist || '').trim(),
        endings: String(b.outline?.endings || '').trim(),
      },
      status: 'available',
      createdAt,
      acceptedAt: '',
      completedNote: '',
      doneFloorId: null,
      alreadyPaidInMainline: false,
    };
  });
}

/**
 * 追加地区委托世界书主动扫描关键词注入块
 */
export function appendBountyScanTokens(baseInjects, ctx, sampledKeywords, refChars) {
  const injects = Array.isArray(baseInjects) ? baseInjects.slice() : [];
  const scanTokens = Array.from(
    new Set([ctx?.regionName, ctx?.exactLocation, ...(sampledKeywords || []), ...(refChars || [])].filter(Boolean))
  );
  if (scanTokens.length > 0) {
    injects.push({
      role: 'system',
      content: `[bounty_lore_scan] ${scanTokens.join(' ')}`,
      position: 'none',
      depth: 0,
      should_scan: true,
    });
  }
  return injects;
}

/**
 * 执行带最多 3 次自动重试的委托生成循环（基于 ai-client 统一软失败与 JSON 校验管线）
 */
export async function runBountyGenerateWithRetry(task, genConfig, onRetry) {
  try {
    const res = await requestAiJson({
      task,
      taskId: task?.taskId,
      generateConfig: genConfig,
      maxAttempts: 3,
      retryDelayMs: 2000,
      throwOnError: false,
      validateJson: (obj) => {
        const check = validateGeneratedBountyPayload(obj);
        return check.valid ? true : check.reason;
      },
      onRetry: ({ attempt, maxRetries }) => {
        if (typeof onRetry === 'function') onRetry(attempt, maxRetries);
      },
    });
    if (res.cancelled || isTaskCancelled(task)) {
      return { cancelled: true, parsed: null, lastErr: null };
    }
    if (!res.ok) {
      return { cancelled: false, parsed: null, lastErr: res.error || new Error('委托 JSON 格式解析失败') };
    }
    return { cancelled: false, parsed: res.data, lastErr: null };
  } catch (innerErr) {
    if (isTaskCancelled(task) || isCancelledError(innerErr)) {
      return { cancelled: true, parsed: null, lastErr: null };
    }
    return { cancelled: false, parsed: null, lastErr: innerErr };
  }
}

/**
 * 格式化委托领赏成功的提示文案
 */
export function formatBountyClaimSuccessMsg(snap, grantedNames) {
  const giftHint = grantedNames.length > 0 ? `，附赠已入库：${grantedNames.join('、')}` : '';
  return snap.alreadyPaidInMainline
    ? `委托 #${snap.id} 已核销（正文已结算，未重复入账${giftHint}）`
    : `已领取委托报酬 ${formatShellCredits(snap.reward)} 贝币${giftHint}`;
}

/**
 * 规范化当地告示列表（最多保留 2 条）
 * @param {unknown} rawNotices
 * @returns {string[]}
 */
export function normalizeGeneratedNotices(rawNotices) {
  return Array.isArray(rawNotices)
    ? rawNotices.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 2)
    : [];
}
