/**
 * @file moments-engine.js
 * @description 好友动态 AI 生成引擎（2:2:3 透明选人、入选角色批量 [Pro] 注入、原生世界书自然触发其余角色、保留私聊上下文与有限视角、JSON 容错自动重试）
 */

import {
  MOMENTS_FORMAT_LOCK,
  MOMENTS_RULE_PROMPT,
  MOMENTS_COT_PROMPT,
  buildMomentsUserInput,
  parseMomentsAiResponse,
} from '../data/moments-prompts.js';
import { matchesRefreshRegion } from '../data/char-regions.js';
import { notify, getPlayerName } from './host-env.js';
import { sharedQueue, uiState, uiHooks } from './state.js';
import { isCancelledError } from './generation-stop.js';
import {
  getFeixunFrontPrompts,
  buildFeixunScanInject,
  fxThinkingMessages,
  buildFeixunUserIdentityBlock,
  getAntiMechPrompt,
} from './ai-generate.js';
import { requestAiJson } from './services/ai-client.js';
import { registerTaskHandler, getTaskHandler, isTaskInFlight } from './services/task-runner.js';
import { clampInt } from './services/text-id-kit.js';
import { getDisplayName } from './time-quote.js';
import { fxBuildEmojiPromptBlock } from './emoji-system.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';
import { enqueueTask } from './task-queue.js';
import { loadProEntriesBatch } from './services/worldbook-ejs.js';
import { isBuiltinPresetEnabled } from './preset-dispatch.js';
import { MOMENTS_DEEPSEEK_TEMPLATE } from './moments-helpers.js';
import {
  getMomentsConfig,
  getMomentsAutoState,
  saveMomentsAutoState,
  applyAiMomentsPosts,
  applyAiMomentsReactions,
} from './moments-store.js';
import {
  buildMomentsPlan,
  selectMomentsParticipants,
  filterMomentPostAuthors,
} from './moments-planner.js';

function buildMomentsThinkingMessages() {
  return fxThinkingMessages({ deepseekTemplate: MOMENTS_DEEPSEEK_TEMPLATE });
}

/**
 * 一次性读取当前绑定世界书，仅对存在 [Pro] 词条的入选角色渲染注入；
 * 保留 export 以兼容现有外部调用方（bounty-engine）。
 */
export async function loadBatchProEntries(participants) {
  try {
    if (!Array.isArray(participants) || participants.length === 0) return '';
    const { text } = await loadProEntriesBatch(participants, {
      limit: Math.max(1, participants.length),
      displayNameResolver: getDisplayName,
      onlyDisabled: !isBuiltinPresetEnabled(),
    });
    return text || '';
  } catch (e) {
    console.warn('[终端] 批量读取动态 [Pro] 词条失败，已跳过:', e);
    return '';
  }
}

function isViewingMomentsPage() {
  return (
    !uiState.activeOverlayView &&
    uiState.activeRootTab === 'discover' &&
    uiState.activeDiscoverSubView === 'moments' &&
    Boolean(uiHooks.isPanelVisible())
  );
}

function setMomentsStatus(msg) {
  uiState.momentsStatusText = msg || '';
  if (isViewingMomentsPage()) uiHooks.renderMomentsView();
}

function buildMomentsEmojiBlock(participants) {
  try {
    return fxBuildEmojiPromptBlock('group_moments', participants, { plainTag: true });
  } catch {
    return '';
  }
}

async function generateAndParseMoments(plan, participants, allowedPostAuthors, taskId, regionOpts = {}, silent = false) {
  const cfg = getMomentsConfig();
  const maxPosts = clampInt(regionOpts.postsPerRefresh, 1, 6, cfg.posts_per_refresh);
  const playerName = getPlayerName() || '漂泊者';
  const userIdentity = buildFeixunUserIdentityBlock(playerName);
  const userInput = buildMomentsUserInput(plan, userIdentity, participants, allowedPostAuthors, { ...regionOpts, postsPerRefresh: maxPosts });
  const emojiBlock = buildMomentsEmojiBlock(participants);
  const antiMech = getAntiMechPrompt();
  const batchProBlock = await loadBatchProEntries(participants);

  let parsedResult = null;
  const res = await requestAiJson({
    taskId,
    shouldAbort: () => sharedQueue.activeTaskId !== taskId,
    maxAttempts: 3,
    retryDelayMs: 2000,
    buildConfig: () => ({
      user_input: userInput,
      max_chat_history: 14,
      injects: buildFeixunScanInject(),
      _wuwa_preset_meta: { taskKind: 'moments', staticBlocks: batchProBlock ? [batchProBlock] : [] },
      ordered_prompts: [
        ...getFeixunFrontPrompts(),
        'world_info_before',
        'persona_description',
        'char_description',
        'world_info_after',
        ...(batchProBlock ? [{ role: 'system', content: batchProBlock, _wuwaContext: true }] : []),
        'chat_history',
        { role: 'user', content: MOMENTS_FORMAT_LOCK },
        { role: 'system', content: MOMENTS_RULE_PROMPT + (antiMech ? `\n${antiMech}` : '') },
        ...(emojiBlock ? [{ role: 'system', content: emojiBlock }] : []),
        { role: 'system', content: MOMENTS_COT_PROMPT },
        'user_input',
        ...buildMomentsThinkingMessages(),
      ],
    }),
    validateJson: (parsedObj) => {
      try {
        parsedResult = parseMomentsAiResponse(parsedObj, plan, {
          participants,
          allowedPostAuthors,
          maxPosts,
        });
        return true;
      } catch (err) {
        return { ok: false, error: err?.message || '动态数据校验失败' };
      }
    },
    onRetry: ({ attempt, maxAttempts, error }) => {
      console.warn(`[终端] 好友动态生成失败，准备重试 (${attempt}/${maxAttempts})`, error);
      if (!silent) notify('warning', `动态生成失败，正在重试 (${attempt}/${maxAttempts})`);
    },
    onExhausted: ({ error }) => {
      if (!silent) notify('error', '动态生成多次失败，已中止任务，请检查网络或模型配置');
      if (error && typeof error === 'object') error._retryNotified = true;
    },
  });
  if (!res?.ok || res.cancelled || sharedQueue.activeTaskId !== taskId) return null;
  return parsedResult;
}

export function hasPendingMomentsTask(targetPostId = null) {
  return isTaskInFlight('moments', (t) => (
    !t._finished && (targetPostId ? t.payload?.targetPostId === targetPostId : t.payload?.mode === 'feed')
  ));
}

export function cancelQueuedMomentPostTasks(postId) {
  if (!postId) return;
  sharedQueue.generationQueue.forEach((t) => {
    if (t && t.type === 'moments' && t.payload?.targetPostId === postId) t._cancelled = true;
  });
}

function renderMomentsIfViewing(ctx) {
  if (isViewingMomentsPage()) (ctx?.uiHooks || uiHooks)?.renderMomentsView?.();
}

export function registerMomentsTaskHandler() {
  return registerTaskHandler('moments', {
    isChatTask: false,
    dedupeKey: (task) => {
      if (task?._finished) return '';
      if (task?.payload?.targetPostId) return `react:${task.payload.targetPostId}`;
      return task?.payload?.mode === 'feed' ? 'feed' : '';
    },
    getLabel: (task) => {
      const rf = task.payload?.regionFilter;
      if (task.payload?.mode === 'react') return '正在等待好友回应...';
      return rf && rf !== 'random' ? `正在刷新「${rf}」动态...` : '正在刷新好友动态...';
    },
    run: (task) => processMomentsTask(task),
    onComplete: (_task, ctx) => renderMomentsIfViewing(ctx),
    onQueueIdle: (ctx) => renderMomentsIfViewing(ctx),
    onCancel: (ctx) => renderMomentsIfViewing(ctx),
  });
}

registerMomentsTaskHandler();

export async function processMomentsTask(task) {
  if (task._cancelled) { task._finished = true; return; }
  const { mode = 'feed', targetPostId = null, force = false, silent = false, regionFilter = 'random', count = null } = task.payload || {};
  task._producedCount = 0;

  try {
    const plan = buildMomentsPlan(mode === 'react' ? targetPostId : null, { regionFilter });
    if (mode === 'react' && !plan.targetPost) { task._finished = true; return; }
    if (plan.audience.length === 0) {
      task._finished = true;
      if (!silent) setMomentsStatus('当前暂无已解锁好友');
      return;
    }
    if (mode !== 'react' && plan.eligiblePostAuthors.length === 0) {
      task._finished = true;
      if (!silent) setMomentsStatus('当前已解锁好友中暂无符合发帖性别条件的角色');
      return;
    }
    if (!force && plan.checked) {
      task._finished = true;
      if (!silent) setMomentsStatus(mode === 'react' ? '这条动态暂时没有新回应' : '当前剧情节点已看过最新动态');
      return;
    }

    const cfg = getMomentsConfig();
    const postsPerRefresh = clampInt(count, 1, 6, cfg.posts_per_refresh);
    const participants = selectMomentsParticipants(plan.audience, {
      maxCount: cfg.max_participants,
      targetPost: plan.targetPost,
      mentionedFriends: plan.mentionedFriends,
      recentPosts: plan.posts,
      genderFilter: mode === 'react' ? 'all' : cfg.gender_filter,
      postsPerRefresh,
      regionFilter: mode === 'react' ? 'random' : plan.regionFilter,
    });
    let allowedPostAuthors = mode === 'react' ? null : filterMomentPostAuthors(participants, cfg.gender_filter);
    let preferredRegionPosters = [];
    if (mode !== 'react' && plan.regionFilter && plan.regionFilter !== 'random' && Array.isArray(allowedPostAuthors)) {
      preferredRegionPosters = allowedPostAuthors.filter((k) => matchesRefreshRegion(k, plan.regionFilter));
      if (preferredRegionPosters.length >= postsPerRefresh) allowedPostAuthors = preferredRegionPosters;
    }

    const parsed = await generateAndParseMoments(
      plan, participants, allowedPostAuthors, task.taskId,
      { regionFilter: plan.regionFilter, preferredRegionPosters, postsPerRefresh }, silent
    );
    task._finished = true;
    if (!parsed || task._cancelled || sharedQueue.activeTaskId !== task.taskId) {
      if (isViewingMomentsPage()) uiHooks.renderMomentsView();
      return;
    }

    const viewing = isViewingMomentsPage();
    if (mode === 'react' && plan.targetPostId) {
      const { addedLikes, addedComments } = await applyAiMomentsReactions(plan, parsed, { markUnread: !viewing });
      const total = addedLikes + addedComments;
      task._producedCount = total;
      if (total > 0) {
        const parts = [];
        if (addedLikes > 0) parts.push(`${addedLikes} 个赞`);
        if (addedComments > 0) parts.push(`${addedComments} 条新评论`);
        setMomentsStatus(`收到 ${parts.join('、')}`);
        syncMomentsToWorldbookIfNeeded().catch(() => {});
      } else {
        setMomentsStatus('好友们暂时没有新回应');
      }
    } else {
      const { addedCount } = await applyAiMomentsPosts(plan, parsed.posts, { markUnread: !viewing });
      task._producedCount = addedCount;
      if (addedCount > 0) {
        setMomentsStatus(`已刷新 ${addedCount} 条新动态`);
        syncMomentsToWorldbookIfNeeded().catch(() => {});
        if (silent && cfg.auto_notify && !viewing) notify('info', `好友动态有 ${addedCount} 条新内容`);
      } else if (!silent) {
        setMomentsStatus('好友们暂时没有发新动态');
      }
    }

    uiHooks.updateDiscoverBadge();
    if (uiState.activeRootTab === 'discover') {
      if (uiState.activeDiscoverSubView === 'moments') uiHooks.renderMomentsView();
      else uiHooks.renderDiscoverTab();
    }
  } catch (err) {
    task._finished = true;
    if (task._cancelled || isCancelledError(err)) return;
    console.warn('[终端] 好友动态生成失败:', err);
    if (!silent) {
      const msg = err?.message || '动态加载失败，请重试';
      setMomentsStatus(msg);
      if (!err?._retryNotified) notify('warning', msg);
    }
  }
}

export async function requestMomentsFeed({ force = false, silent = false, regionFilter = 'random', count = null } = {}) {
  if (!getTaskHandler('moments')) registerMomentsTaskHandler();
  const normRegion = regionFilter && regionFilter !== 'random' ? regionFilter : 'random';
  const overrideCount = count !== null && count !== undefined ? clampInt(count, 1, 6, null) : null;
  const plan = buildMomentsPlan(null, { regionFilter: normRegion });
  if (plan.audience.length === 0) {
    if (!silent) notify('info', '当前还没有已解锁好友');
    return { skipped: true, reason: 'no_friends' };
  }
  if (plan.eligiblePostAuthors.length === 0) {
    if (!silent) notify('info', '当前已解锁好友中暂无符合发帖性别条件的角色');
    return { skipped: true, reason: 'no_eligible_posters' };
  }
  if (!force && plan.checked) {
    if (!silent) setMomentsStatus('当前剧情节点已看最新，再次点击可强制刷新');
    return { skipped: true, reason: 'checked' };
  }
  if (hasPendingMomentsTask(null)) {
    if (!silent) notify('info', '正在刷新动态，请稍候');
    return { skipped: true, reason: 'busy' };
  }
  const taskId = await enqueueTask({
    type: 'moments',
    charKey: '__moments_feed__',
    _priorityHead: !silent,
    payload: { mode: 'feed', targetPostId: null, force, silent, regionFilter: normRegion, count: overrideCount },
  });
  if (!taskId) return { skipped: true, reason: 'queue_full' };
  if (isViewingMomentsPage()) uiHooks.renderMomentsView?.();
  return { queued: true };
}

export async function requestMomentReactions(postId, { force = false } = {}) {
  if (!postId) return { skipped: true };
  if (!getTaskHandler('moments')) registerMomentsTaskHandler();
  const plan = buildMomentsPlan(postId);
  if (!plan.targetPost || plan.audience.length === 0) return { skipped: true, reason: 'no_friends' };
  if (!force && plan.checked) {
    setMomentsStatus('这条动态当前暂无更多新回应');
    return { skipped: true, reason: 'checked' };
  }
  if (hasPendingMomentsTask(postId)) return { skipped: true, reason: 'busy' };
  await enqueueTask({
    type: 'moments',
    charKey: '__moments_react__',
    _priorityHead: true,
    payload: { mode: 'react', targetPostId: postId, force, silent: false },
  });
  return { queued: true };
}

export async function checkAutoMomentsTrigger(floorId) {
  const cfg = getMomentsConfig();
  if (!cfg.auto_refresh) return false;
  if (typeof floorId !== 'number' || floorId < 2) return false;
  if (sharedQueue.generationQueue.length > 0 || sharedQueue.isQueueRunning) return false;

  const autoState = getMomentsAutoState();
  if (floorId - (autoState.last_floor || 0) < cfg.floor_gap) return false;

  const plan = buildMomentsPlan(null);
  if (plan.audience.length === 0 || plan.eligiblePostAuthors.length === 0 || plan.checked) return false;

  await saveMomentsAutoState({ last_floor: floorId });
  if (Math.random() * 100 > cfg.probability) return false;

  await requestMomentsFeed({ force: false, silent: true });
  return true;
}
