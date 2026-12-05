/**
 * @file moments-engine.js
 * @description 好友动态 AI 生成引擎（2:2:3 透明选人、入选角色批量 [Pro] 注入、原生世界书自然触发其余角色、保留私聊上下文与有限视角、JSON 容错自动重试）
 */

import { FEIXUN_BYPASS_PRIME, FEIXUN_OUTPUT_DEEPSEEK_REASONING } from '../data/ai-prompts-data.js';
import {
  MOMENTS_FORMAT_LOCK,
  MOMENTS_RULE_PROMPT,
  MOMENTS_COT_PROMPT,
  buildMomentsUserInput,
  parseMomentsAiResponse,
} from '../data/moments-prompts.js';
import { getHostWin, notify, getPlayerName } from './host-env.js';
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
import { getDisplayName } from './time-quote.js';
import { fxBuildEmojiPromptBlock } from './emoji-system.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';
import { enqueueTask } from './task-queue.js';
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
import { matchesRefreshRegion } from '../data/char-regions.js';

const MOMENTS_DEEPSEEK_TEMPLATE =
  '\n<思考要求>\n你在 reasoning_content 中，请依照前文 <cot> 的结构逐项完成思考，覆盖有限视角与人设核查。\n在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出最终所需的合法纯 JSON 对象，不附带额外解说或代码块围栏。\n</思考要求>';

function buildMomentsThinkingMessages() {
  if (fxThinkingMode() === 'deepseek') {
    return [
      { role: 'user', content: MOMENTS_DEEPSEEK_TEMPLATE },
      { role: 'user', content: FEIXUN_OUTPUT_DEEPSEEK_REASONING },
    ];
  }
  return fxThinkingMessages();
}

/**
 * 一次性读取当前绑定世界书，仅对存在 [Pro] 词条的入选角色渲染注入；
 * 没有 [Pro] 词条的角色（仅 [Lite]、单文件男角色、自建角色）不做任何额外注入，交由酒馆原生世界书自然扫描触发。
 */
export async function loadBatchProEntries(participants) {
  try {
    if (!Array.isArray(participants) || participants.length === 0) return '';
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
    if (entries.length === 0) return '';

    const proEntriesOnly = entries.filter((e) => e && e.content && /\[Pro\]/i.test(String(e.comment || e.name || '')));
    if (proEntriesOnly.length === 0) return '';

    let ejsCtx = null;
    const canEjs = Boolean(hw?.EjsTemplate && typeof hw.EjsTemplate.evalTemplate === 'function');
    if (canEjs) {
      try {
        ejsCtx = await hw.EjsTemplate.prepareContext();
        if (hw.Mvu && hw.Mvu.getMvuData) {
          const mvuObj = hw.Mvu.getMvuData({ type: 'message', message_id: 'latest' });
          if (mvuObj && mvuObj.stat_data) ejsCtx.mvu = mvuObj.stat_data;
        }
      } catch { ejsCtx = null; }
    }

    const matchedBlocks = [];
    const usedUidSet = new Set();
    for (const charKey of participants) {
      if (!charKey || charKey.startsWith('group_')) continue;
      const displayName = getDisplayName(charKey);
      let proEntry = proEntriesOnly.find((e) => String(e.comment || e.name || '').includes(displayName));
      if (!proEntry) {
        proEntry = proEntriesOnly.find((e) => {
          const keys = Array.isArray(e.key) ? e.key : Array.isArray(e.keys) ? e.keys : [];
          return keys.join(' ').includes(displayName);
        });
      }
      if (!proEntry) continue;
      const dedupeKey = proEntry.uid ?? proEntry.comment ?? proEntry.name;
      if (usedUidSet.has(dedupeKey)) continue;
      usedUidSet.add(dedupeKey);

      let text = String(proEntry.content || '');
      if (canEjs && ejsCtx) {
        try { text = await hw.EjsTemplate.evalTemplate(text, ejsCtx); } catch { /* fallback raw */ }
      }
      if (text && text.trim()) matchedBlocks.push(text.trim());
    }
    return matchedBlocks.join('\n\n');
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
  const playerName = getPlayerName() || '漂泊者';
  const userIdentity = buildFeixunUserIdentityBlock(playerName);
  const userInput = buildMomentsUserInput(plan, userIdentity, participants, allowedPostAuthors, regionOpts);
  const emojiBlock = buildMomentsEmojiBlock(participants);
  const antiMech = getAntiMechPrompt();
  const batchProBlock = await loadBatchProEntries(participants);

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
        max_chat_history: 14,
        injects: buildFeixunScanInject(),
        ordered_prompts: [
          ...getFeixunFrontPrompts(),
          'world_info_before',
          'persona_description',
          'char_description',
          'world_info_after',
          ...(batchProBlock ? [{ role: 'system', content: batchProBlock }] : []),
          'chat_history',
          { role: 'system', content: FEIXUN_BYPASS_PRIME },
          { role: 'user', content: MOMENTS_FORMAT_LOCK },
          { role: 'system', content: MOMENTS_RULE_PROMPT + (antiMech ? `\n${antiMech}` : '') },
          ...(emojiBlock ? [{ role: 'system', content: emojiBlock }] : []),
          { role: 'system', content: MOMENTS_COT_PROMPT },
          'user_input',
          ...buildMomentsThinkingMessages(),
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
      return parseMomentsAiResponse(cleaned, plan, {
        participants,
        allowedPostAuthors,
        maxPosts: cfg.posts_per_refresh,
      });
    } catch (err) {
      lastErr = err;
      if (isTaskCancelled(taskId) || isCancelledError(err)) return null;
      retry++;
      if (retry < maxRetries) {
        console.warn(`[终端] 好友动态生成失败，准备重试 (${retry}/${maxRetries})`, err);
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

export function hasPendingMomentsTask(targetPostId = null) {
  return sharedQueue.generationQueue.some(
    (t) =>
      t &&
      t.type === 'moments' &&
      !t._cancelled &&
      !t._finished &&
      (targetPostId ? t.payload?.targetPostId === targetPostId : t.payload?.mode === 'feed')
  );
}

export function cancelQueuedMomentPostTasks(postId) {
  if (!postId) return;
  sharedQueue.generationQueue.forEach((t) => {
    if (t && t.type === 'moments' && t.payload?.targetPostId === postId) {
      t._cancelled = true;
    }
  });
}

export async function processMomentsTask(task) {
  if (task._cancelled) { task._finished = true; return; }
  const { mode = 'feed', targetPostId = null, force = false, silent = false, regionFilter = 'random' } = task.payload || {};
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
    const participants = selectMomentsParticipants(plan.audience, {
      maxCount: cfg.max_participants,
      targetPost: plan.targetPost,
      recentPosts: plan.posts,
      genderFilter: mode === 'react' ? 'all' : cfg.gender_filter,
      postsPerRefresh: cfg.posts_per_refresh,
      regionFilter: mode === 'react' ? 'random' : plan.regionFilter,
      placeHint: plan.worldCtx.place || '',
    });
    let allowedPostAuthors =
      mode === 'react' ? null : filterMomentPostAuthors(participants, cfg.gender_filter);
    let preferredRegionPosters = [];
    if (mode !== 'react' && plan.regionFilter && plan.regionFilter !== 'random' && Array.isArray(allowedPostAuthors)) {
      preferredRegionPosters = allowedPostAuthors.filter((k) => matchesRefreshRegion(k, plan.regionFilter));
      if (preferredRegionPosters.length >= cfg.posts_per_refresh) {
        allowedPostAuthors = preferredRegionPosters;
      }
    }

    const parsed = await generateAndParseMoments(
      plan,
      participants,
      allowedPostAuthors,
      task.taskId,
      { regionFilter: plan.regionFilter, preferredRegionPosters },
      silent
    );
    task._finished = true;
    if (!parsed || task._cancelled || sharedQueue.activeTaskId !== task.taskId) {
      if (isViewingMomentsPage()) uiHooks.renderMomentsView();
      return;
    }

    const viewing = isViewingMomentsPage();
    if (mode === 'react' && plan.targetPostId) {
      const { addedLikes, addedComments } = await applyAiMomentsReactions(plan, parsed, {
        markUnread: !viewing,
      });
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
      const { addedCount } = await applyAiMomentsPosts(plan, parsed.posts, {
        markUnread: !viewing,
      });
      task._producedCount = addedCount;
      if (addedCount > 0) {
        setMomentsStatus(`已刷新 ${addedCount} 条新动态`);
        syncMomentsToWorldbookIfNeeded().catch(() => {});
        if (silent && cfg.auto_notify && !viewing) {
          notify('info', `好友动态有 ${addedCount} 条新内容`);
        }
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
    console.warn('[终端] 好友动态生成失败:', err);
    if (!silent) {
      const msg = err?.message || '动态加载失败，请重试';
      setMomentsStatus(msg);
      if (!err?._pvpNotified) notify('warning', msg);
    }
  }
}

export async function requestMomentsFeed({ force = false, silent = false, regionFilter = 'random' } = {}) {
  const normRegion = regionFilter && regionFilter !== 'random' ? regionFilter : 'random';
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
  await enqueueTask({
    type: 'moments',
    charKey: '__moments_feed__',
    _priorityHead: !silent,
    payload: { mode: 'feed', targetPostId: null, force, silent, regionFilter: normRegion },
  });
  return { queued: true };
}

export async function requestMomentReactions(postId, { force = false } = {}) {
  if (!postId) return { skipped: true };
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
