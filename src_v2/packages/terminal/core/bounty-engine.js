/**
 * @file bounty-engine.js
 * @description 地区委托板生成引擎（按当前精确地点/自选地区、四类委托人混抽、防剧透、《巫师3》式幕后大纲与结单领赏防重闭环）
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import {
  BOUNTY_COT_PROMPT, BOUNTY_FORMAT_LOCK, BOUNTY_REGION_OPTIONS, BOUNTY_RULE_PROMPT,
} from '../data/bounty-prompts.js';
import { getHostWin, notify } from './host-env.js';
import { sharedQueue, uiHooks, uiState, withStoreLock } from './state.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import { enqueueTask } from './task-queue.js';
import { getCurrentGameTime, getDisplayName, isPostludeModeActive } from './time-quote.js';
import { loadBatchProEntries } from './moments-engine.js';
import {
  buildCustomApiOption, buildFeixunScanInject, callFeixunGenerateRaw,
  getFeixunFrontPrompts, shouldStreamCustomApi, stripThinkTags,
} from './ai-generate.js';
import {
  applyWalletTransaction, getPlayerBalance, grantBountyBonusItems, rollbackAndEraseLedgerEntries,
} from './economy-wallet.js';
import {
  getActiveBounties, getBountyAutoState, getBountyConfig,
  getBountyStore, mutateBountyStore, saveBountyAutoState,
} from './bounty-store.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';
import {
  buildBountyPoolPromptLines, buildBountyThinkingMessages, resolveBountyIssuerMeta,
  resolveBountyRegionContext, sampleBountyCandidatePool, sampleBountyReferenceKeywords,
} from './bounty-planner.js';

export { BOUNTY_REGION_OPTIONS, resolveBountyRegionContext };

function extractJsonBlock(rawText) {
  const clean = stripThinkTags(rawText || '').trim();
  const fenced = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const src = fenced ? fenced[1].trim() : clean;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(src.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function hasPendingBountyTask() {
  return (sharedQueue.generationQueue || []).some((t) => t && t.type === 'bounty');
}

export async function refreshLocalBounties(selectedOpt = 'current', { silent = false } = {}) {
  if (!isPostludeModeActive()) {
    if (!silent) notify('info', '地区委托仅在后日谈模式下可用');
    return false;
  }
  if (hasPendingBountyTask()) {
    if (!silent) notify('info', '地区委托正在刷新中，请稍候...');
    return false;
  }
  if (!silent) {
    uiState.bountyStatusText = '正在刷新当地委托...';
    uiHooks.renderBountyView?.();
  }
  await enqueueTask({
    type: 'bounty',
    charKey: '__bounty__',
    payload: { selectedOpt: selectedOpt || 'current', silent: Boolean(silent) },
  });
  return true;
}

export async function processBountyTask(task) {
  const selectedOpt = task.payload?.selectedOpt || 'current';
  const silent = Boolean(task.payload?.silent);
  try {
    const cfg = getBountyConfig();
    const ctx = resolveBountyRegionContext(selectedOpt);
    const count = cfg.bounties_per_refresh || 4;
    const poolInfo = sampleBountyCandidatePool(ctx, {
      refCharCount: cfg.ref_char_count,
      allowFutureSpoiler: cfg.allow_future_spoiler,
    });
    const sampledKeywords = sampleBountyReferenceKeywords(ctx, 12, 4);
    const refChars = poolInfo.candidateKeys;
    const batchProBlock = refChars.length > 0 ? await loadBatchProEntries(refChars) : '';

    const scanTokens = Array.from(
      new Set([ctx.regionName, ctx.exactLocation, ...sampledKeywords, ...refChars].filter(Boolean))
    );
    const injects = buildFeixunScanInject();
    if (scanTokens.length > 0) {
      injects.push({
        role: 'system',
        content: `[bounty_lore_scan] ${scanTokens.join(' ')}`,
        position: 'none',
        depth: 0,
        should_scan: true,
      });
    }

    const prompt = [
      '【独立任务 - 生成《鸣潮》地区公告板委托】',
      `当前游戏时间：${getCurrentGameTime()}`,
      `目标地点：${ctx.exactLocation}（所属区域：${ctx.regionName}）`,
      sampledKeywords.length > 0 ? `本次地区风物与异境参考关键词（可选取材）：${sampledKeywords.join('、')}` : '',
      `请生成 ${count} 条差异化当地委托 + 1~2 条贴合风土的简短当地告示（可自然包含 1 条心之集域错位、小型索诺拉或跨区异境单）。`,
      '',
      buildBountyPoolPromptLines(poolInfo, count),
      '',
      '请先严格完成前文 <cot> 中的 8 个构思问题（4 阶段展开 + 合理定价与实物奖励），每条委托对象内必须保留完整的 outline（truth 与 4 步 stages），最后只输出单个合法 JSON 对象：',
      '{"notices":["当地简讯1"],"bounties":[{"title":"简洁委托名","issuerName":"署名","issuerKey":"","location":"具体子地点","summary":"委托人口吻写的60~120字说明","delivery":"明确交付与验收方式","reward":120000,"bonusItems":[{"target":"inventory","name":"物品或声骸名","category":"声骸","qty":1,"desc":"简洁外观与用途"}],"outline":{"truth":"真实原委与来龙去脉","stages":[{"step":1,"name":"初探与疑点","goal":"到场看到的表面状况与不对劲"},{"step":2,"name":"查证与碰撞","goal":"顺线索发现的矛盾证词或异常"},{"step":3,"name":"波折与揭底","goal":"突发状况或对质揭开真相"},{"step":4,"name":"抉择与余波","goal":"2~3条处理路线与收场影响"}]}}]}',
    ].filter(Boolean).join('\n');

    const maxRetries = 3;
    let retryCount = 0;
    let parsed = null;
    let lastErr = null;

    while (retryCount < maxRetries && !isTaskCancelled(task)) {
      try {
        const raw = await callFeixunGenerateRaw({
          generation_id: task.taskId,
          should_silence: true,
          should_stream: shouldStreamCustomApi(),
          custom_api: buildCustomApiOption(),
          max_chat_history: 16,
          user_input: prompt,
          injects,
          ordered_prompts: [
            ...getFeixunFrontPrompts(),
            'world_info_before',
            'persona_description',
            'char_description',
            'world_info_after',
            ...(batchProBlock ? [{ role: 'system', content: batchProBlock }] : []),
            'chat_history',
            { role: 'user', content: BOUNTY_FORMAT_LOCK },
            { role: 'system', content: BOUNTY_RULE_PROMPT },
            { role: 'system', content: BOUNTY_COT_PROMPT },
            'user_input',
            ...buildBountyThinkingMessages(),
          ],
        });
        if (sharedQueue.activeTaskId !== task.taskId) return;
        const rawStr = typeof raw === 'string' ? raw : '';
        if (!rawStr.trim() || rawStr.includes('[请求失败:') || rawStr.includes('[Request Failed')) {
          throw new Error('接口返回空或软失败');
        }
        const obj = extractJsonBlock(rawStr);
        const invalidJson = !obj || !Array.isArray(obj.bounties) || obj.bounties.length === 0;
        const missingOutline =
          !invalidJson &&
          obj.bounties.some(
            (b) =>
              !String(b?.outline?.truth || '').trim() ||
              !Array.isArray(b?.outline?.stages) ||
              b.outline.stages.filter((s) => s && (s.name || s.goal)).length < 3
          );
        if (invalidJson || missingOutline) {
          throw new Error(missingOutline ? '委托缺少 outline 大纲或 4 阶段规划' : '委托 JSON 格式解析失败');
        }
        parsed = obj;
        break;
      } catch (innerErr) {
        if (isTaskCancelled(task) || isCancelledError(innerErr)) return;
        lastErr = innerErr;
        retryCount++;
        if (retryCount < maxRetries) {
          uiState.bountyStatusText = `刷新失败，正在重试 (${retryCount}/${maxRetries})...`;
          sharedQueue.currentTaskDesc = `刷新地区委托失败，重试 (${retryCount}/${maxRetries})...`;
          uiHooks.updateGlobalBannerUI();
          uiHooks.renderBountyView?.();
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    if (isTaskCancelled(task)) return;
    if (!parsed) {
      console.error('[终端] 刷新地区委托连续失败:', lastErr);
      if (!silent) notify('error', '刷新委托失败，请检查 API 设置后重试');
      return;
    }

    const prefixMap = { huanglong: 'JZ', rinascita: 'LG', lahai: 'XJ', blackshores: 'BS', roaming: 'SL' };
    const idPrefix = prefixMap[ctx.regionId] || 'SL';
    const seqBase = Math.floor(100 + Math.random() * 800);
    const createdAt = getCurrentGameTime();

    const newItems = parsed.bounties.slice(0, count).map((b, idx) => {
      const issuerMeta = resolveBountyIssuerMeta(b, poolInfo);
      const reward = Math.max(10000, Math.round(Number(b.reward) || 60000));
      const bonusItems = Array.isArray(b.bonusItems)
        ? b.bonusItems
            .filter((it) => it && it.name)
            .slice(0, 2)
            .map((it) => ({
              target: it.target === 'asset' ? 'asset' : 'inventory',
              name: String(it.name || '').trim().slice(0, 32),
              category: String(it.category || '杂物').trim() || '杂物',
              qty: Math.max(1, Math.round(Number(it.qty) || 1)),
              desc: String(it.desc || '').trim().slice(0, 48),
            }))
            .filter((it) => it.name)
        : [];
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
        bonusItems,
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

    const newNotices = Array.isArray(parsed.notices)
      ? parsed.notices.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 2)
      : [];

    await mutateBountyStore((store) => {
      const kept = store.items.filter((x) => x && x.status !== 'available');
      store.items = [...newItems, ...kept];
      store.notices = newNotices;
      store.lastLocation = ctx.exactLocation;
      store.lastRegionId = ctx.regionId;
      store.lastOptionId = ctx.optionId || selectedOpt;
      store.lastRefreshedAt = Date.now();
    });

    uiHooks.updateDiscoverBadge?.();
    if (newItems.length > 0) {
      uiHooks.showBallNotify?.({ kind: 'bounty', title: '地区委托', body: `收到 ${newItems.length} 条新的当地委托`, targetType: 'bounty' });
    }
    if (!silent || cfg.auto_notify) {
      notify('success', silent ? `后日谈地区委托已更新 (${newItems.length} 条)` : `已刷新 ${newItems.length} 条当地委托`);
    }
  } catch (e) {
    console.error('[终端] 刷新地区委托异常:', e);
    if (!silent) notify('error', '刷新委托失败，请检查 API 设置');
  } finally {
    uiState.bountyStatusText = '';
    uiHooks.renderBountyView?.();
  }
}

export async function checkAutoBountyTrigger(floorId) {
  const cfg = getBountyConfig();
  if (!cfg.auto_refresh || !isPostludeModeActive()) return false;
  if (typeof floorId !== 'number' || floorId < 2) return false;
  if (sharedQueue.generationQueue.length > 0 || sharedQueue.isQueueRunning) return false;

  const autoState = getBountyAutoState();
  if (floorId - (autoState.last_floor || 0) < cfg.floor_gap) return false;

  await saveBountyAutoState({ last_floor: floorId });
  if (Math.random() * 100 > cfg.probability) return false;

  await refreshLocalBounties('current', { silent: true });
  return true;
}

export async function acceptBounty(bountyId) {
  if (!isPostludeModeActive()) {
    notify('info', '地区委托仅在后日谈模式下可用');
    return false;
  }
  let ok = false;
  let reason = '';
  const maxActive = getBountyConfig().max_active_bounties || 3;
  const balanceAtAccept = getPlayerBalance();
  await mutateBountyStore((store) => {
    const activeCount = getActiveBounties(store).length;
    if (activeCount >= maxActive) {
      reason = `同时最多承接 ${maxActive} 条进行中委托`;
      return;
    }
    const item = store.items.find((b) => b && b.id === bountyId && b.status === 'available');
    if (!item) { reason = '未找到可接取的委托'; return; }
    item.status = 'active';
    item.acceptedAt = getCurrentGameTime();
    item.balanceAtAccept = balanceAtAccept;
    ok = true;
  });
  if (!ok) { notify('warning', reason); return false; }
  await syncMomentsToWorldbookIfNeeded();
  uiHooks.renderBountyView?.();
  uiHooks.updateDiscoverBadge?.();
  notify('success', '已接取委托，相关大纲已同步至当前剧情上下文');
  return true;
}

export async function abandonBounty(bountyId) {
  let ok = false;
  await mutateBountyStore((store) => {
    const item = store.items.find((b) => b && b.id === bountyId && (b.status === 'active' || b.status === 'ready_to_claim'));
    if (!item) return;
    item.status = 'available';
    item.acceptedAt = '';
    item.completedNote = '';
    item.doneFloorId = null;
    item.alreadyPaidInMainline = false;
    delete item.balanceAtAccept;
    ok = true;
  });
  if (!ok) return false;
  await syncMomentsToWorldbookIfNeeded();
  uiHooks.renderBountyView?.();
  uiHooks.updateDiscoverBadge?.();
  notify('info', '已放弃该委托，已放回可接取列表');
  return true;
}

/**
 * 接收正文 `<fx_bounty_done id="..." note="..."/>` 通知：
 * 切为 `ready_to_claim`（待领赏）并点亮发现页红点；同时做弱模型防呆（防同楼双倍加钱）
 */
export async function handleMainlineBountyDones(doneList, floorId) {
  if (!Array.isArray(doneList) || doneList.length === 0) return;
  let changed = false;
  const curBal = getPlayerBalance();

  await mutateBountyStore((store) => {
    for (const d of doneList) {
      const targetId = String(d.bountyId || '').trim();
      const item = store.items.find((b) => b && b.id === targetId && b.status === 'active');
      if (!item) continue;
      item.status = 'ready_to_claim';
      item.completedNote = String(d.note || '已在正文中完成交付').trim();
      item.doneFloorId = floorId;
      // 弱模型防呆：若正文同楼已被 AI 自行增加了恰好等于报酬的贝币，标记跳过二次加钱
      if (typeof item.balanceAtAccept === 'number' && curBal - item.balanceAtAccept === item.reward) {
        item.alreadyPaidInMainline = true;
      }
      changed = true;
    }
  });

  if (changed) {
    await syncMomentsToWorldbookIfNeeded();
    uiHooks.renderBountyView?.();
    uiHooks.updateDiscoverBadge?.();
    uiHooks.showBallNotify?.({ kind: 'bounty', title: '地区委托', body: '委托已完成，可前往领取报酬', targetType: 'bounty' });
    notify('success', '委托已完成，可前往「发现 → 地区委托」领取报酬');
  }
}

const claimingBountyIds = new Set();

/**
 * 核销并领取委托赏金（状态锁死 completed，写入 `_贝币账本` 杜绝重复索酬）
 */
export async function claimBountyReward(bountyId, { manual = false } = {}) {
  if (!bountyId || claimingBountyIds.has(bountyId)) return false;
  claimingBountyIds.add(bountyId);
  try {
    const snap = await withStoreLock(async () => {
      const hit = getBountyStore().items.find((b) => b && b.id === bountyId);
      return hit ? { ...hit, bonusItems: Array.isArray(hit.bonusItems) ? hit.bonusItems.slice() : [] } : null;
    });
    if (!snap) return false;
    if (snap.status === 'completed') { notify('info', '该委托已结清报酬'); return false; }
    if (snap.status !== 'ready_to_claim' && !(manual && snap.status === 'active')) return false;

    let walletRes = null;
    const rollbackWallet = async () => {
      if (!walletRes?.ok) return;
      await rollbackAndEraseLedgerEntries({
        delta: -snap.reward, allowClamp: true, refIds: [snap.id],
        ledgerLines: walletRes.mvuLine ? [walletRes.mvuLine] : [],
      }).catch(() => {});
    };

    if (!snap.alreadyPaidInMainline) {
      walletRes = await applyWalletTransaction({
        delta: snap.reward, summary: `委托结清 #${snap.id} ${snap.title}`,
        category: 'bounty_reward', counterpart: snap.issuerName, refId: snap.id,
        mvuLine: `[委托已结清] #${snap.id} ${snap.title}(${snap.issuerName}) | +${formatShellCredits(snap.reward)}贝币 | 终端托管已入账，禁重复索酬`,
      });
      if (!walletRes?.ok) { notify('error', walletRes?.reason || '领赏失败'); return false; }
    }

    const hasBonus = !snap.bonusGranted && snap.bonusItems.some((it) => it && String(it.name || '').trim());
    const bonusRes = hasBonus ? await grantBountyBonusItems(snap.bonusItems, { detailed: true }) : { ok: true, granted: [] };
    if (hasBonus && !bonusRes.ok) {
      await rollbackWallet();
      notify('error', '附赠道具入库失败，请稍后重试');
      return false;
    }
    const grantedNames = bonusRes.granted || [];

    let saved = false, saveErr = false;
    try {
      await mutateBountyStore((store) => {
        const item = store.items.find((b) => b && b.id === bountyId);
        if (!item || item.status === 'completed') return;
        item.status = 'completed';
        item.completedAt = getCurrentGameTime();
        if (hasBonus) item.bonusGranted = true;
        if (!item.completedNote) item.completedNote = manual ? '已手动确认完成' : '已完成交付';
        saved = true;
      });
    } catch { saved = false; saveErr = true; }
    if (!saved) {
      await rollbackWallet();
      if (saveErr) notify('error', '委托核销落盘失败，请稍后重试');
      return false;
    }

    await syncMomentsToWorldbookIfNeeded();
    uiHooks.renderBountyView?.();
    uiHooks.updateDiscoverBadge?.();
    const giftHint = grantedNames.length > 0 ? `，附赠已入库：${grantedNames.join('、')}` : '';
    const okMsg = snap.alreadyPaidInMainline
      ? `委托 #${snap.id} 已核销（正文已结算，未重复入账${giftHint}）`
      : `已领取委托报酬 ${formatShellCredits(snap.reward)} 贝币${giftHint}`;
    notify('success', okMsg);
    return true;
  } finally {
    claimingBountyIds.delete(bountyId);
  }
}

/** 删楼 / 重 roll 对账：若某条待领赏委托对应的完成楼层已被删或标签消失，自动回退为进行中 */
export async function reconcileReadyBounties(validBountyDoneByFloor, scanStart, lastId) {
  let changed = false;
  await mutateBountyStore((store) => {
    for (const item of store.items) {
      if (!item || item.status !== 'ready_to_claim' || typeof item.doneFloorId !== 'number') continue;
      const gone =
        item.doneFloorId > lastId ||
        (item.doneFloorId >= scanStart && !validBountyDoneByFloor.get(item.doneFloorId)?.has(item.id));
      if (gone) {
        item.status = 'active';
        item.doneFloorId = null;
        item.completedNote = '';
        item.alreadyPaidInMainline = false;
        changed = true;
      }
    }
  });
  if (changed) {
    await syncMomentsToWorldbookIfNeeded();
    uiHooks.renderBountyView?.();
    uiHooks.updateDiscoverBadge?.();
  }
}

/** 将一条出发执行委托的行动填入酒馆输入框 `#send_textarea` */
export function fillBountyActionToChatInput(bountyId) {
  const item = getBountyStore().items.find((b) => b && b.id === bountyId);
  if (!item) return;
  const hw = getHostWin();
  const ta = hw?.document?.querySelector?.('#send_textarea') || document.querySelector('#send_textarea');
  if (!ta) { notify('warning', '未找到聊天输入框'); return; }
  const text = `前往${item.location}，着手处理委托「${item.title}」（委托人：${item.issuerName}）。`;
  ta.value = ta.value.trim() ? `${ta.value.trim()}\n${text}` : text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
  notify('success', '已填入聊天输入框');
}
