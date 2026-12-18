/**
 * @file forum-engine.js
 * @description 索拉论坛 AI 生成引擎（世界书论坛设定主动注入、地区随机关键词+角色触发、四模式破限思维链与队列调度）
 */

import {
  FORUM_FORMAT_LOCK, FORUM_RULE_PROMPT, FORUM_COT_PROMPT, buildForumUserInput, parseForumAiResponse,
} from '../data/forum-prompts.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { notify, getPlayerName } from './host-env.js';
import { sharedQueue, uiState, uiHooks } from './state.js';
import { isCancelledError } from './generation-stop.js';
import {
  getFeixunFrontPrompts, buildFeixunScanInject, fxThinkingMessages,
  buildFeixunUserIdentityBlock, getAntiMechPrompt,
} from './ai-generate.js';
import { requestAiJson } from './services/ai-client.js';
import { loadProEntriesBatch } from './services/worldbook-ejs.js';
import { getDisplayName } from './time-quote.js';
import { isBuiltinPresetEnabled } from './preset-dispatch.js';
import { registerTaskHandler, getTaskHandler, isTaskInFlight } from './services/task-runner.js';
import { clampInt } from './services/text-id-kit.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';
import { enqueueTask } from './task-queue.js';
import { mutateMvu } from './services/mvu-bridge.js';
import {
  FORUM_DEEPSEEK_TEMPLATE, buildForumGuguEmojiBlock, collectPostHiddenRoleKeys, loadForumLoreAndProContext,
} from './forum-helpers.js';
import { getForumConfig, getForumAutoState, saveForumAutoState } from './forum-store.js';
import { applyAiForumFeed, applyAiForumReplies } from './forum-mutations.js';
import { buildForumPlan, sampleForumRefChars, sampleForumWorldKeywords } from './forum-planner.js';

function buildForumThinkingMessages() {
  return fxThinkingMessages({ deepseekTemplate: FORUM_DEEPSEEK_TEMPLATE });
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

async function persistForumElapsedWorldTime(nextWorldTime) {
  if (!nextWorldTime) return;
  try {
    const mvuRes = await mutateMvu(
      (statData) => {
        if (!statData['世界'] || typeof statData['世界'] !== 'object') {
          statData['世界'] = {};
        }
        statData['世界']['当前时间'] = nextWorldTime;
      },
      { applyStoryLogic: true, emitUpdate: true, source: 'forum' }
    );
    if (mvuRes.ok && !mvuRes.skipped) {
      uiHooks.updateCurrentTimeBarUI();
    } else if (!mvuRes.ok) {
      console.warn('[终端] 论坛推进游戏时间写入 MVU 失败:', mvuRes.reason);
    }
  } catch (err) {
    console.warn('[终端] 论坛推进游戏时间写入 MVU 异常:', err);
  }
}

async function generateAndParseForum(plan, taskId, silent = false) {
  const cfg = getForumConfig();
  const playerName = getPlayerName() || '漂泊者';
  const userIdentity = buildFeixunUserIdentityBlock(playerName);

  const sampledChars = sampleForumRefChars(plan.targetForumIds, cfg.ref_char_count, plan.unlockStatus);
  const hiddenChars = collectPostHiddenRoleKeys(plan.targetPost);
  const mergedChars = Array.from(new Set([...hiddenChars, ...sampledChars]));

  const kwCount = plan.mode === 'feed' ? 5 : 3;
  const sampledKeywords = sampleForumWorldKeywords(plan.targetForumIds, plan.ipFilter, kwCount);
  const builtinOn = isBuiltinPresetEnabled();
  const { forumLoreBlock, batchProBlock: helperProBlock } = await loadForumLoreAndProContext(
    plan.targetForumIds,
    builtinOn ? mergedChars : []
  );
  let batchProBlock = helperProBlock;
  if (!builtinOn && mergedChars.length > 0) {
    const proRes = await loadProEntriesBatch(mergedChars, {
      limit: Math.max(6, mergedChars.length),
      displayNameResolver: getDisplayName,
      onlyDisabled: true,
    }).catch(() => ({ text: '' }));
    batchProBlock = proRes?.text || '';
  }

  const userInput = buildForumUserInput(plan, userIdentity, mergedChars, sampledKeywords);
  const emojiBlock = buildForumGuguEmojiBlock();
  const antiMech = getAntiMechPrompt();

  const forumNames = plan.targetForumIds.map((fid) => FORUM_CHANNEL_MAP[fid]?.name).filter(Boolean);
  const scanTokens = Array.from(
    new Set([...forumNames, plan.ipFilter, ...sampledKeywords, ...mergedChars].filter(Boolean))
  );
  const baseInjects = buildFeixunScanInject();
  if (scanTokens.length > 0) {
    baseInjects.push({
      role: 'system', content: `[forum_lore_scan] ${scanTokens.join(' ')}`,
      position: 'none', depth: 0, should_scan: true,
    });
  }

  let parsedResult = null;
  const res = await requestAiJson({
    taskId,
    shouldAbort: () => sharedQueue.activeTaskId !== taskId,
    maxAttempts: 3,
    retryDelayMs: 2000,
    buildConfig: () => ({
      user_input: userInput,
      max_chat_history: 12,
      injects: baseInjects,
      _wuwa_preset_meta: { taskKind: 'forum', staticBlocks: [forumLoreBlock, batchProBlock].filter(Boolean) },
      ordered_prompts: [
        ...getFeixunFrontPrompts(),
        'world_info_before',
        'persona_description',
        'char_description',
        'world_info_after',
        ...(forumLoreBlock ? [{ role: 'system', content: forumLoreBlock, _wuwaContext: true }] : []),
        ...(batchProBlock ? [{ role: 'system', content: batchProBlock, _wuwaContext: true }] : []),
        'chat_history',
        { role: 'user', content: FORUM_FORMAT_LOCK },
        { role: 'system', content: FORUM_RULE_PROMPT + (antiMech ? `\n${antiMech}` : '') },
        ...(emojiBlock ? [{ role: 'system', content: emojiBlock }] : []),
        { role: 'system', content: FORUM_COT_PROMPT },
        'user_input',
        ...buildForumThinkingMessages(),
      ],
    }),
    validateJson: (parsedObj) => {
      try {
        const maxPosts = clampInt(plan.requestedCount, 1, 6, cfg.posts_per_refresh);
        parsedResult = parseForumAiResponse(parsedObj, plan, {
          validRefChars: mergedChars,
          maxPosts,
        });
        return true;
      } catch (err) {
        return { ok: false, error: err?.message || '论坛数据校验失败' };
      }
    },
    onRetry: ({ attempt, maxAttempts, error }) => {
      console.warn(`[终端] 索拉论坛生成失败，准备重试 (${attempt}/${maxAttempts})`, error);
      if (!silent) notify('warning', `论坛生成失败，正在重试 (${attempt}/${maxAttempts})`);
    },
    onExhausted: ({ error }) => {
      if (!silent) notify('error', '论坛生成多次失败，已中止任务，请检查网络或模型配置');
      if (error && typeof error === 'object') error._retryNotified = true;
    },
  });
  if (!res?.ok || res.cancelled || sharedQueue.activeTaskId !== taskId) return null;
  return parsedResult;
}

export function hasPendingForumTask(targetPostId = null) {
  return isTaskInFlight('forum', (t) => (
    !t._finished && (targetPostId ? t.payload?.targetPostId === targetPostId : t.payload?.mode === 'feed')
  ));
}

export function cancelQueuedForumPostTasks(postId) {
  if (!postId) return;
  sharedQueue.generationQueue.forEach((t) => {
    if (t && t.type === 'forum' && t.payload?.targetPostId === postId) t._cancelled = true;
  });
}

function renderForumIfViewing(ctx) {
  if (isViewingForumPage()) (ctx?.uiHooks || uiHooks)?.renderForumView?.();
}

export function registerForumTaskHandler() {
  return registerTaskHandler('forum', {
    isChatTask: false,
    dedupeKey: (task) => {
      if (task?._finished) return '';
      if (task?.payload?.targetPostId) return `reply:${task.payload.targetPostId}`;
      return task?.payload?.mode === 'feed' ? 'feed' : '';
    },
    getLabel: (task) => {
      const ff = task.payload?.forumFilter;
      const chName = ff && ff !== 'all' ? FORUM_CHANNEL_MAP[ff]?.name || '' : '';
      if (task.payload?.mode === 'feed') return chName ? `正在刷新${chName}...` : '正在刷新索拉论坛...';
      return '正在等待网友回复...';
    },
    run: (task) => processForumTask(task),
    onComplete: (_task, ctx) => renderForumIfViewing(ctx),
    onQueueIdle: (ctx) => renderForumIfViewing(ctx),
    onCancel: (ctx) => renderForumIfViewing(ctx),
  });
}

registerForumTaskHandler();

export async function processForumTask(task) {
  if (task._cancelled) { task._finished = true; return; }
  const {
    mode = 'feed', forumFilter = 'all', ipFilter = '', extraTopic = '', count = null,
    targetPostId = null, force = false, silent = false,
  } = task.payload || {};
  task._producedCount = 0;

  try {
    const plan = buildForumPlan(mode, { forumFilter, ipFilter, extraTopic, targetPostId, count });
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
        if (silent && cfg.auto_notify && !viewing) notify('info', `索拉论坛有 ${addedCount} 篇新帖`);
      } else if (!silent) {
        setForumStatus('版面暂时没有新帖');
      }
    } else {
      const { addedFloors, addedSubs, addedLikes, playerReplyLikes, nextWorldTime } =
        await applyAiForumReplies(plan, parsed, { markUnread: !viewing });
      const total = addedFloors + addedSubs;
      task._producedCount = total;
      await persistForumElapsedWorldTime(nextWorldTime);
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
    if (task._cancelled || isCancelledError(err)) return;
    console.warn('[终端] 索拉论坛生成失败:', err);
    if (!silent) {
      const msg = err?.message || '论坛加载失败，请重试';
      setForumStatus(msg);
      if (!err?._retryNotified) notify('warning', msg);
    }
  }
}

export async function requestForumFeed({
  forumFilter = 'all', ipFilter = '', extraTopic = '', count = null, force = true, silent = false,
} = {}) {
  if (!getTaskHandler('forum')) registerForumTaskHandler();
  const overrideCount = count !== null && count !== undefined ? clampInt(count, 1, 6, null) : null;
  const plan = buildForumPlan('feed', { forumFilter, ipFilter, extraTopic, count: overrideCount });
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
  const taskId = await enqueueTask({
    type: 'forum',
    charKey: '__forum_feed__',
    _priorityHead: !silent,
    payload: { mode: 'feed', forumFilter, ipFilter, extraTopic, count: overrideCount, targetPostId: null, force, silent },
  });
  if (!taskId) return { skipped: true, reason: 'queue_full' };
  if (isViewingForumPage()) uiHooks.renderForumView?.();
  return { queued: true };
}

export async function requestForumPostReplies(postId, { mode = 'thread_continue', force = true } = {}) {
  if (!postId) return { skipped: true };
  if (!getTaskHandler('forum')) registerForumTaskHandler();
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
      mode, forumFilter: plan.targetPost.forum, ipFilter: '', extraTopic: '',
      targetPostId: postId, force, silent: false,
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
