/**
 * @file forum-engine.js
 * @description 索拉论坛 AI 生成引擎（世界书论坛设定主动注入、地区随机关键词+角色触发、四模式破限思维链与队列调度）
 */

import { FEIXUN_BYPASS_PRIME, FEIXUN_OUTPUT_DEEPSEEK_REASONING } from '../data/ai-prompts-data.js';
import {
  FORUM_FORMAT_LOCK,
  FORUM_RULE_PROMPT,
  FORUM_COT_PROMPT,
  buildForumUserInput,
  parseForumAiResponse,
} from '../data/forum-prompts.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostWin, notify, getPlayerName, apiGetVariables, apiInsertOrAssignVariables } from './host-env.js';
import { sharedQueue, uiState, uiHooks } from './state.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import {
  getFeixunFrontPrompts,
  buildFeixunScanInject,
  callFeixunGenerateRaw,
  buildCustomApiOption,
  shouldStreamCustomApi,
  fxThinkingMode,
  fxThinkingMessages,
  stripThinkTags,
  buildFeixunUserIdentityBlock,
  getAntiMechPrompt,
} from './ai-generate.js';
import { getFxEmojiMap } from './emoji-system.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';
import { enqueueTask } from './task-queue.js';
import { loadBatchProEntries } from './moments-engine.js';
import {
  getForumConfig,
  getForumAutoState,
  saveForumAutoState,
} from './forum-store.js';
import {
  applyAiForumFeed,
  applyAiForumReplies,
} from './forum-mutations.js';
import {
  buildForumPlan,
  sampleForumRefChars,
  sampleForumWorldKeywords,
} from './forum-planner.js';

const FORUM_DEEPSEEK_TEMPLATE =
  '\n<思考要求>\n你在 reasoning_content 中，请依照前文 <cot> 的结构逐项完成思考，覆盖板块隔离、有限视角与真实网感核查。\n在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出最终所需的合法纯 JSON 对象，不附带额外解说或代码块围栏。\n</思考要求>';

function buildForumThinkingMessages() {
  if (fxThinkingMode() === 'deepseek') {
    return [
      { role: 'user', content: FORUM_DEEPSEEK_TEMPLATE },
      { role: 'user', content: FEIXUN_OUTPUT_DEEPSEEK_REASONING },
    ];
  }
  return fxThinkingMessages();
}

/** 主动从绑定主世界书读取「索拉里斯各地论坛」及（涉及星炬论坛时）「星炬论坛与校园怪谈」设定块 */
async function loadForumLoreEntries(targetForumIds = []) {
  try {
    const hw = getHostWin();
    const th = hw?.TavernHelper || globalThis.TavernHelper;
    if (!th || typeof th.getCharLorebooks !== 'function') return '';
    const charLorebooks = await th.getCharLorebooks({ type: 'all' });
    const bookNames = [];
    if (charLorebooks?.primary) bookNames.push(charLorebooks.primary);
    if (Array.isArray(charLorebooks?.additional)) bookNames.push(...charLorebooks.additional);
    if (bookNames.length === 0) return '';

    const entries = [];
    for (const bookName of bookNames) {
      try {
        const list = await th.getLorebookEntries(bookName);
        if (Array.isArray(list)) entries.push(...list);
      } catch { /* ignore */ }
    }
    const wantLahai = targetForumIds.includes('lahai');
    const matched = entries.filter((e) => {
      const name = String(e?.comment || e?.name || '');
      if (!e?.content) return false;
      if (name.includes('索拉里斯各地论坛')) return true;
      if (wantLahai && name.includes('星炬论坛与校园怪谈')) return true;
      return false;
    });
    if (matched.length === 0) return '';

    let ejsCtx = null;
    const canEjs = Boolean(hw?.EjsTemplate && typeof hw.EjsTemplate.evalTemplate === 'function');
    if (canEjs) {
      try {
        ejsCtx = await hw.EjsTemplate.prepareContext();
        if (hw.Mvu && hw.Mvu.getMvuData) {
          const mvuObj = hw.Mvu.getMvuData({ type: 'message', message_id: 'latest' });
          if (mvuObj?.stat_data) ejsCtx.mvu = mvuObj.stat_data;
        }
      } catch { ejsCtx = null; }
    }

    const blocks = [];
    for (const entry of matched) {
      let text = String(entry.content || '');
      if (canEjs && ejsCtx) {
        try { text = await hw.EjsTemplate.evalTemplate(text, ejsCtx); } catch { /* fallback */ }
      }
      if (text.trim()) blocks.push(text.trim());
    }
    return blocks.join('\n\n');
  } catch (e) {
    console.warn('[终端] 读取论坛世界书设定失败，已跳过:', e);
    return '';
  }
}

/** 仅向模型暴露「咕咕河豚」表情清单，与论坛前端纯净选择器保持一致 */
function buildForumGuguEmojiBlock() {
  try {
    const map = getFxEmojiMap();
    const groups = Array.isArray(map?.groups) ? map.groups : [];
    const gugu = groups.find((g) => g && (g.id === 'guguhetun' || g.name === '咕咕河豚'));
    if (!gugu || !Array.isArray(gugu.items) || gugu.items.length === 0) return '';
    const tags = gugu.items
      .filter((it) => it && it.name)
      .map((it) => `[表情: ${gugu.name}-${fxNormalizeEmojiName(it.name)}]`);
    if (tags.length === 0) return '';
    return `<AVAILABLE_EMOJIS>\n仅允许使用以下咕咕河豚表情（可不用，严禁自造）：\n${tags.join('、')}\n</AVAILABLE_EMOJIS>`;
  } catch {
    return '';
  }
}

function isViewingForumPage() {
  return (
    !uiState.activeOverlayView &&
    uiState.activeRootTab === 'discover' &&
    uiState.activeDiscoverSubView === 'forum' &&
    Boolean(uiHooks.isPanelVisible())
  );
}

function setForumStatus(msg) {
  uiState.forumStatusText = msg || '';
  if (isViewingForumPage()) uiHooks.renderForumView();
}

/** 收集帖子内已记录的隐藏客串角色，确保续盖时一并喂给模型维持马甲一致性 */
function collectPostHiddenRoleKeys(post) {
  const set = new Set();
  if (!post) return [];
  if (post.authorRoleKey) set.add(post.authorRoleKey);
  (post.replies || []).forEach((r) => {
    if (r?.authorRoleKey) set.add(r.authorRoleKey);
    (r?.subs || []).forEach((s) => {
      if (s?.authorRoleKey) set.add(s.authorRoleKey);
    });
  });
  return Array.from(set);
}

async function generateAndParseForum(plan, taskId, silent = false) {
  const cfg = getForumConfig();
  const playerName = getPlayerName() || '漂泊者';
  const userIdentity = buildFeixunUserIdentityBlock(playerName);

  // 随机抽取对应地区的参考角色（默认 3 个）；若单帖续盖且帖子已有潜伏角色则优先保留
  const sampledChars = sampleForumRefChars(plan.targetForumIds, cfg.ref_char_count, plan.unlockStatus);
  const hiddenChars = collectPostHiddenRoleKeys(plan.targetPost);
  const mergedChars = Array.from(new Set([...hiddenChars, ...sampledChars]));

  // 从目标论坛对应的真实世界书关键词池随机抽取 4~6 个关键词用于唤醒原生世界书
  const kwCount = plan.mode === 'feed' ? 5 : 3;
  const sampledKeywords = sampleForumWorldKeywords(plan.targetForumIds, plan.ipFilter, kwCount);

  const [forumLoreBlock, batchProBlock] = await Promise.all([
    loadForumLoreEntries(plan.targetForumIds),
    loadBatchProEntries(mergedChars),
  ]);

  const userInput = buildForumUserInput(plan, userIdentity, mergedChars, sampledKeywords);
  const emojiBlock = buildForumGuguEmojiBlock();
  const antiMech = getAntiMechPrompt();

  // 把随机关键词、目标论坛名、以及本次参考角色名装入 should_scan 隐藏注入，触发酒馆原生世界书条目
  const forumNames = plan.targetForumIds.map((fid) => FORUM_CHANNEL_MAP[fid]?.name).filter(Boolean);
  const scanTokens = Array.from(
    new Set([...forumNames, plan.ipFilter, ...sampledKeywords, ...mergedChars].filter(Boolean))
  );
  const baseInjects = buildFeixunScanInject();
  if (scanTokens.length > 0) {
    baseInjects.push({
      role: 'system',
      content: `[forum_lore_scan] ${scanTokens.join(' ')}`,
      position: 'none',
      depth: 0,
      should_scan: true,
    });
  }

  let retry = 0;
  const maxRetries = 3;
  let lastErr = null;
  while (retry < maxRetries && !isTaskCancelled(taskId)) {
    try {
      const generateConfig = {
        generation_id: taskId,
        should_silence: true,
        should_stream: shouldStreamCustomApi(),
        custom_api: buildCustomApiOption(),
        user_input: userInput,
        max_chat_history: 12,
        injects: baseInjects,
        ordered_prompts: [
          ...getFeixunFrontPrompts(),
          'world_info_before',
          'persona_description',
          'char_description',
          'world_info_after',
          ...(forumLoreBlock ? [{ role: 'system', content: forumLoreBlock }] : []),
          ...(batchProBlock ? [{ role: 'system', content: batchProBlock }] : []),
          'chat_history',
          { role: 'system', content: FEIXUN_BYPASS_PRIME },
          { role: 'user', content: FORUM_FORMAT_LOCK },
          { role: 'system', content: FORUM_RULE_PROMPT + (antiMech ? `\n${antiMech}` : '') },
          ...(emojiBlock ? [{ role: 'system', content: emojiBlock }] : []),
          { role: 'system', content: FORUM_COT_PROMPT },
          'user_input',
          ...buildForumThinkingMessages(),
        ],
      };

      const aiResponse = await callFeixunGenerateRaw(generateConfig);
      if (sharedQueue.activeTaskId !== taskId) return null;
      const rawText = typeof aiResponse === 'string' ? aiResponse : '';
      const cleaned = stripThinkTags(rawText).trim();
      if (
        !rawText.trim() ||
        !cleaned ||
        rawText.includes('[请求失败:') ||
        rawText.includes('[Request Failed')
      ) {
        throw new Error('模型返回为空或请求失败');
      }
      return parseForumAiResponse(cleaned, plan, {
        validRefChars: mergedChars,
        maxPosts: cfg.posts_per_refresh,
      });
    } catch (err) {
      lastErr = err;
      if (isTaskCancelled(taskId) || isCancelledError(err)) return null;
      retry++;
      if (retry < maxRetries) {
        console.warn(`[终端] 索拉论坛生成失败，准备重试 (${retry}/${maxRetries})`, err);
        if (!silent) {
          notify('warning', `空回 or 激情PVP，正在重试 (${retry}/${maxRetries})`);
        }
        await new Promise((r) => setTimeout(r, 2000));
      } else {
        if (!silent) {
          notify('error', 'PVP打输了（悲），已中止生成任务。也有可能插头有问题，自己检查一下');
        }
        if (lastErr && typeof lastErr === 'object') lastErr._pvpNotified = true;
        throw lastErr;
      }
    }
  }
  return null;
}

export function hasPendingForumTask(targetPostId = null) {
  return sharedQueue.generationQueue.some(
    (t) =>
      t &&
      t.type === 'forum' &&
      !t._cancelled &&
      !t._finished &&
      (targetPostId ? t.payload?.targetPostId === targetPostId : t.payload?.mode === 'feed')
  );
}

export function cancelQueuedForumPostTasks(postId) {
  if (!postId) return;
  sharedQueue.generationQueue.forEach((t) => {
    if (t && t.type === 'forum' && t.payload?.targetPostId === postId) {
      t._cancelled = true;
    }
  });
}

export async function processForumTask(task) {
  if (task._cancelled) { task._finished = true; return; }
  const {
    mode = 'feed',
    forumFilter = 'all',
    ipFilter = '',
    extraTopic = '',
    targetPostId = null,
    force = false,
    silent = false,
  } = task.payload || {};
  task._producedCount = 0;

  try {
    const plan = buildForumPlan(mode, { forumFilter, ipFilter, extraTopic, targetPostId });
    if (plan.targetForumIds.length === 0) {
      task._finished = true;
      if (!silent) setForumStatus('对应地区需结识至少 3 位好友后才开放');
      return;
    }
    if ((mode === 'post_replies' || mode === 'thread_continue') && !plan.targetPost) {
      task._finished = true;
      return;
    }
    if (!force && plan.checked) {
      task._finished = true;
      if (!silent) setForumStatus(mode === 'feed' ? '当前节点已看过最新帖子' : '这篇帖子暂时没有新回复');
      return;
    }

    const parsed = await generateAndParseForum(plan, task.taskId, silent);
    task._finished = true;
    if (!parsed || task._cancelled || sharedQueue.activeTaskId !== task.taskId) {
      if (isViewingForumPage()) uiHooks.renderForumView();
      return;
    }

    const viewing = isViewingForumPage();
    const cfg = getForumConfig();
    if (mode === 'feed') {
      const { addedCount } = await applyAiForumFeed(plan, parsed, { markUnread: !viewing });
      task._producedCount = addedCount;
      if (addedCount > 0) {
        setForumStatus(`已刷新 ${addedCount} 篇新帖`);
        syncMomentsToWorldbookIfNeeded().catch(() => {});
        if (silent && cfg.auto_notify && !viewing) {
          notify('info', `索拉论坛有 ${addedCount} 篇新帖`);
        }
      } else if (!silent) {
        setForumStatus('版面暂时没有新帖');
      }
    } else {
      const { addedFloors, addedSubs, addedLikes, playerReplyLikes, nextWorldTime } =
        await applyAiForumReplies(plan, parsed, { markUnread: !viewing });
      const total = addedFloors + addedSubs;
      task._producedCount = total;
      if (nextWorldTime) {
        try {
          const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
          if (mvuData?.stat_data) {
            if (!mvuData.stat_data['世界'] || typeof mvuData.stat_data['世界'] !== 'object') {
              mvuData.stat_data['世界'] = {};
            }
            mvuData.stat_data['世界']['当前时间'] = nextWorldTime;
            await apiInsertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
          }
        } catch { /* ignore */ }
        uiHooks.updateCurrentTimeBarUI();
      }
      if (total > 0 || addedLikes > 0 || playerReplyLikes > 0) {
        const parts = [];
        if (total > 0) parts.push(`${total} 条新回复`);
        if (playerReplyLikes > 0) parts.push(`评论获 ${playerReplyLikes} 个赞`);
        else if (addedLikes > 0) parts.push(`主帖获 ${addedLikes} 个赞`);
        setForumStatus(`收到 ${parts.join('、')}`);
        syncMomentsToWorldbookIfNeeded().catch(() => {});
      } else if (!silent) {
        setForumStatus('暂时还没有新的网友回复');
      }
    }

    uiHooks.updateDiscoverBadge();
    if (uiState.activeRootTab === 'discover') {
      if (uiState.activeDiscoverSubView === 'forum') uiHooks.renderForumView();
      else uiHooks.renderDiscoverTab();
    }
  } catch (err) {
    task._finished = true;
    console.warn('[终端] 索拉论坛生成失败:', err);
    if (!silent) {
      const msg = err?.message || '论坛加载失败，请重试';
      setForumStatus(msg);
      if (!err?._pvpNotified) notify('warning', msg);
    }
  }
}

export async function requestForumFeed({
  forumFilter = 'all',
  ipFilter = '',
  extraTopic = '',
  force = true,
  silent = false,
} = {}) {
  const plan = buildForumPlan('feed', { forumFilter, ipFilter, extraTopic });
  if (plan.targetForumIds.length === 0) {
    if (!silent) {
      const ch = FORUM_CHANNEL_MAP[forumFilter];
      if (ch) {
        const cnt = plan.unlockStatus[forumFilter]?.count || 0;
        notify('info', `需结识至少 3 位${ch.region}好友后开放${ch.name}（当前 ${cnt}/3）`);
      } else {
        notify('info', '在任一地区结识至少 3 位好友后即可开放对应论坛');
      }
    }
    return { skipped: true, reason: 'locked' };
  }
  if (!force && plan.checked) {
    if (!silent) setForumStatus('当前节点已看过最新帖子');
    return { skipped: true, reason: 'checked' };
  }
  if (hasPendingForumTask(null)) {
    if (!silent) notify('info', '正在刷新论坛帖子，请稍候');
    return { skipped: true, reason: 'busy' };
  }
  await enqueueTask({
    type: 'forum',
    charKey: '__forum_feed__',
    _priorityHead: !silent,
    payload: {
      mode: 'feed',
      forumFilter,
      ipFilter,
      extraTopic,
      targetPostId: null,
      force,
      silent,
    },
  });
  return { queued: true };
}

export async function requestForumPostReplies(postId, { mode = 'thread_continue', force = true } = {}) {
  if (!postId) return { skipped: true };
  const plan = buildForumPlan(mode, { targetPostId: postId });
  if (!plan.targetPost) return { skipped: true, reason: 'missing' };
  if (plan.targetForumIds.length === 0) {
    const ch = FORUM_CHANNEL_MAP[plan.targetPost.forum];
    if (ch) {
      const cnt = plan.unlockStatus[ch.id]?.count || 0;
      notify('info', `${ch.name}当前未开放，需结识至少 3 位${ch.region}好友（当前 ${cnt}/3）`);
    }
    return { skipped: true, reason: 'locked' };
  }
  if (!force && plan.checked) {
    setForumStatus('这篇帖子暂时没有更多新回复');
    return { skipped: true, reason: 'checked' };
  }
  if (hasPendingForumTask(postId)) {
    notify('info', '正在等待网友回复，请稍候');
    return { skipped: true, reason: 'busy' };
  }
  await enqueueTask({
    type: 'forum',
    charKey: '__forum_reply__',
    _priorityHead: true,
    payload: {
      mode,
      forumFilter: plan.targetPost.forum,
      ipFilter: '',
      extraTopic: '',
      targetPostId: postId,
      force,
      silent: false,
    },
  });
  return { queued: true };
}

export async function checkAutoForumTrigger(floorId) {
  const cfg = getForumConfig();
  if (!cfg.auto_refresh) return false;
  if (typeof floorId !== 'number' || floorId < 2) return false;
  if (sharedQueue.generationQueue.length > 0 || sharedQueue.isQueueRunning) return false;

  const autoState = getForumAutoState();
  if (floorId - (autoState.last_floor || 0) < cfg.floor_gap) return false;

  const plan = buildForumPlan('feed', { forumFilter: 'all' });
  if (plan.targetForumIds.length === 0 || plan.checked) return false;

  await saveForumAutoState({ last_floor: floorId });
  if (Math.random() * 100 > cfg.probability) return false;

  await requestForumFeed({ forumFilter: 'all', force: false, silent: true });
  return true;
}
