/**
 * @file bounty-engine.js
 * @description 地区委托板生成引擎（按当前精确地点/自选地区、四类委托人混抽、防剧透、《巫师3》式幕后大纲与结单领赏防重闭环）
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { FORUM_CHANNELS, FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { ALL_REGIONS_TAG, getCharRegions, getRegionParent } from '../data/char-regions.js';
import { getHostWin, notify } from './host-env.js';
import { sharedQueue, uiHooks, uiState } from './state.js';
import { enqueueTask } from './task-queue.js';
import {
  getCurrentGameTime,
  getCurrentPlotWeight,
  getCurrentWorldPlace,
  getDisplayName,
} from './time-quote.js';
import { getUnlockedMomentFriends } from './moments-planner.js';
import {
  buildCustomApiOption,
  callFeixunGenerateRaw,
  getFeixunFrontPrompts,
  stripThinkTags,
} from './ai-generate.js';
import { applyWalletTransaction, getPlayerBalance } from './economy-wallet.js';
import {
  MAX_ACTIVE_BOUNTIES,
  getActiveBounties,
  getBountyConfig,
  getBountyStore,
  mutateBountyStore,
} from './bounty-store.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';

export const BOUNTY_REGION_OPTIONS = [
  { id: 'current', label: '当前所在地' },
  { id: 'huanglong', label: '瑝珑 · 今州' },
  { id: 'rinascita', label: '黎那汐塔 · 拉古那' },
  { id: 'lahai', label: '拉海洛 · 星炬学院' },
  { id: 'blackshores', label: '黑海岸' },
];

export function resolveBountyRegionContext(selectedOpt = 'current') {
  const worldPlace = String(getCurrentWorldPlace() || '').trim() || '瑝珑-今州城';
  if (selectedOpt && selectedOpt !== 'current' && FORUM_CHANNEL_MAP[selectedOpt]) {
    const ch = FORUM_CHANNEL_MAP[selectedOpt];
    return { regionId: ch.id, regionName: ch.region, exactLocation: `${ch.region}-${ch.ip}`, channel: ch };
  }
  const lower = worldPlace.toLowerCase();
  let matched = null;
  if (/瑝珑|今州|乘霄|玄方|华胥|明庭|梦州|越州|重州/.test(worldPlace)) matched = FORUM_CHANNEL_MAP.huanglong;
  else if (/黎那汐塔|拉古那|七丘|黎乔利|莉莉兰德|阿维纽林|桑古伊斯/.test(worldPlace)) matched = FORUM_CHANNEL_MAP.rinascita;
  else if (/拉海洛|星炬|罗伊冰原|浮光林|坠剑湖|黯原|深空/.test(worldPlace)) matched = FORUM_CHANNEL_MAP.lahai;
  else if (/黑海岸|泰缇斯/.test(worldPlace) || lower.includes('blackshore')) matched = FORUM_CHANNEL_MAP.blackshores;

  return {
    regionId: matched ? matched.id : 'roaming',
    regionName: matched ? matched.region : '索拉里斯',
    exactLocation: worldPlace,
    channel: matched || {
      id: 'roaming',
      name: '当地委托板',
      region: '索拉里斯',
      orbClass: 'is-huanglong',
      logoUrl: FORUM_CHANNELS[0].logoUrl,
    },
  };
}

function charMatchesRegion(charKey, regionName, pw) {
  if (!charKey || !regionName || regionName === '索拉里斯') return true;
  const tags = getCharRegions(charKey, pw);
  if (tags.length === 0 || tags.includes(ALL_REGIONS_TAG)) return false;
  return tags.some((t) => t === regionName || getRegionParent(t) === regionName);
}

/**
 * 按 35% 已解锁联系人 / 20% 当地未结识角色 / 10% 未登场角色(防剧透匿名) / 35% 本地 NPC 规划本批委托人槽位
 */
function planIssuerSlots(regionName, count) {
  const pw = getCurrentPlotWeight();
  const unlockedSet = new Set(getUnlockedMomentFriends({ genderFilter: 'all' }));
  const allChars = Object.keys(FEIXUN_DB.characters || {}).filter(
    (k) => k && !k.startsWith('group_') && k !== '漂泊者（男）' && k !== '漂泊者（女）'
  );
  const localUnlocked = allChars.filter((k) => unlockedSet.has(k) && charMatchesRegion(k, regionName, pw));
  const localUnknown = allChars.filter(
    (k) => !unlockedSet.has(k) && charMatchesRegion(k, regionName, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) <= pw
  );
  const localFuture = allChars.filter(
    (k) => !unlockedSet.has(k) && charMatchesRegion(k, regionName, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) > pw
  );

  const pickOne = (arr, used) => {
    const pool = arr.filter((k) => !used.has(k));
    if (pool.length === 0) return null;
    const hit = pool[Math.floor(Math.random() * pool.length)];
    used.add(hit);
    return hit;
  };

  const used = new Set();
  const slots = [];
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    if (r < 0.35) {
      const k = pickOne(localUnlocked, used);
      if (k) { slots.push({ issuerType: 'contact', charKey: k, spoilerGuard: false }); continue; }
    } else if (r < 0.55) {
      const k = pickOne(localUnknown, used);
      if (k) { slots.push({ issuerType: 'unknown_char', charKey: k, spoilerGuard: false }); continue; }
    } else if (r < 0.65) {
      const k = pickOne(localFuture, used);
      if (k) { slots.push({ issuerType: 'future_char', charKey: k, spoilerGuard: true }); continue; }
    }
    slots.push({ issuerType: 'npc', charKey: '', spoilerGuard: false });
  }
  return slots;
}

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

export async function refreshLocalBounties(selectedOpt = 'current') {
  if (hasPendingBountyTask()) {
    notify('info', '地区委托正在刷新中，请稍候...');
    return false;
  }
  uiState.bountyStatusText = '正在刷新当地委托...';
  uiHooks.renderBountyView?.();
  await enqueueTask({
    type: 'bounty',
    charKey: '__bounty__',
    payload: { selectedOpt: selectedOpt || 'current' },
  });
  return true;
}

export async function processBountyTask(task) {
  const selectedOpt = task.payload?.selectedOpt || 'current';
  try {
    const cfg = getBountyConfig();
    const ctx = resolveBountyRegionContext(selectedOpt);
    const count = cfg.bounties_per_refresh || 4;
    const slots = planIssuerSlots(ctx.regionName, count);

    const slotLines = slots.map((s, idx) => {
      if (s.issuerType === 'contact') return `${idx + 1}. 飞讯已结识角色：${getDisplayName(s.charKey)}（直接署真名）`;
      if (s.issuerType === 'unknown_char') return `${idx + 1}. 当地未结识角色：${getDisplayName(s.charKey)}（署真名，日常或自然初遇契机）`;
      if (s.issuerType === 'future_char') return `${idx + 1}. 主线未登场角色（防剧透！必须用匿名/化名/商行代发，严禁泄露真名与主线反转，仅限外围事务）`;
      return `${idx + 1}. 普通本地 NPC 或当地组织（如呜呜物流、攀花饭馆、马和杂货、巡宁所、研究院、拉古那商行/船夫等）`;
    }).join('\n');

    const prompt = [
      '【独立任务 - 生成《鸣潮》当地公告板委托】',
      `当前游戏时间：${getCurrentGameTime()}`,
      `目标地点：${ctx.exactLocation}（所属大区：${ctx.regionName}）`,
      `需生成 ${count} 条当地委托 + 1~2 条简短当地公告（如巡宁所提醒、商铺日常、演出预告等）。`,
      '',
      '【本批委托人分配】',
      slotLines,
      '',
      '【生成要求（重要）】',
      '1. 委托必须映射目标地点正在发生的真实风土与具体处境，禁止清一色“去郊外打怪/打老鼠”的廉价套路，也严禁出现经验值、积分等虚构数值。',
      '2. 报酬参考索拉里斯贝币高面值物价（一顿便饭 6000-9000、一星武器 2万、四星铸造费 10万），按委托实际内容自然给出合理整数贝币，不做死板区间限制。',
      '3. 基调必须多样化：包含轻松日常/整活小事，也可以有藏着隐情、反转或温和道德抉择的《巫师3》式支线。',
      '4. 每条委托必须附带幕后大纲 outline，明确锁死事件规模上限（例如只是误会、局部纠纷或小规模异动，严禁让后续把修风车这类小事无限拔高成灭世大危机）。',
      '5. 严禁输出破折号或多余解释，只返回一个合法 JSON 对象：',
      '{"notices":["当地简讯1"],"bounties":[{"title":"简洁委托名","issuerName":"署名","location":"具体子地点","summary":"委托人口吻写的60~110字委托说明","delivery":"明确交付与验收方式","reward":25000,"outline":{"truth":"真实面貌与规模上限","twist":"过程可能遇到的波折或反差","endings":"结局分支与玩家抉择"}}]}',
    ].join('\n');

    const maxRetries = 3;
    let retryCount = 0;
    let parsed = null;
    let lastErr = null;

    while (retryCount < maxRetries && sharedQueue.activeTaskId === task.taskId) {
      try {
        const raw = await callFeixunGenerateRaw({
          generation_id: task.taskId,
          should_silence: true,
          should_stream: false,
          custom_api: buildCustomApiOption(),
          max_chat_history: 16,
          user_input: prompt,
          ordered_prompts: [
            ...getFeixunFrontPrompts(),
            'world_info_before',
            'world_info_after',
            'chat_history',
            'user_input',
          ],
        });
        if (sharedQueue.activeTaskId !== task.taskId) return;
        const rawStr = typeof raw === 'string' ? raw : '';
        if (!rawStr.trim() || rawStr.includes('[请求失败:') || rawStr.includes('[Request Failed')) {
          throw new Error('接口返回空或软失败');
        }
        const obj = extractJsonBlock(rawStr);
        if (!obj || !Array.isArray(obj.bounties) || obj.bounties.length === 0) {
          throw new Error('委托 JSON 格式解析失败');
        }
        parsed = obj;
        break;
      } catch (innerErr) {
        if (sharedQueue.activeTaskId !== task.taskId) return;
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

    if (sharedQueue.activeTaskId !== task.taskId) return;
    if (!parsed) {
      console.error('[终端] 刷新地区委托连续失败:', lastErr);
      notify('error', '刷新委托失败，请检查 API 设置后重试');
      return;
    }

    const prefixMap = { huanglong: 'JZ', rinascita: 'LG', lahai: 'XJ', blackshores: 'BS', roaming: 'SL' };
    const idPrefix = prefixMap[ctx.regionId] || 'SL';
    const seqBase = Math.floor(100 + Math.random() * 800);
    const createdAt = getCurrentGameTime();

    const newItems = parsed.bounties.slice(0, count).map((b, idx) => {
      const slot = slots[idx] || { issuerType: 'npc', charKey: '', spoilerGuard: false };
      const reward = Math.max(1000, Math.round(Number(b.reward) || 15000));
      return {
        id: `${idPrefix}-${seqBase + idx}`,
        regionId: ctx.regionId,
        regionName: ctx.regionName,
        location: String(b.location || ctx.exactLocation).trim(),
        title: String(b.title || '当地委托').trim().slice(0, 28),
        issuerName: String(b.issuerName || (slot.charKey && !slot.spoilerGuard ? getDisplayName(slot.charKey) : '当地委托人')).trim(),
        issuerType: slot.issuerType,
        issuerCharKey: slot.spoilerGuard ? '' : slot.charKey,
        spoilerGuard: Boolean(slot.spoilerGuard),
        summary: String(b.summary || '').trim(),
        delivery: String(b.delivery || '完成后向委托人或终端确认交付').trim(),
        reward,
        outline: {
          truth: String(b.outline?.truth || '常规本地委托，不涉及重大主线危机。').trim(),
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
      store.lastRefreshedAt = Date.now();
    });

    uiHooks.updateDiscoverBadge?.();
    notify('success', `已刷新 ${newItems.length} 条当地委托`);
  } catch (e) {
    console.error('[终端] 刷新地区委托异常:', e);
    notify('error', '刷新委托失败，请检查 API 设置');
  } finally {
    uiState.bountyStatusText = '';
    uiHooks.renderBountyView?.();
  }
}

export async function acceptBounty(bountyId) {
  let ok = false;
  let reason = '';
  const balanceAtAccept = getPlayerBalance();
  await mutateBountyStore((store) => {
    const activeCount = getActiveBounties(store).length;
    if (activeCount >= MAX_ACTIVE_BOUNTIES) {
      reason = `同时最多承接 ${MAX_ACTIVE_BOUNTIES} 条进行中委托`;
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
  notify('success', '已揭榜接取，委托大纲已同步至当前剧情上下文');
  return true;
}

export async function abandonBounty(bountyId) {
  let ok = false;
  await mutateBountyStore((store) => {
    const item = store.items.find((b) => b && b.id === bountyId && (b.status === 'active' || b.status === 'ready_to_claim'));
    if (!item) return;
    item.status = 'abandoned';
    ok = true;
  });
  if (!ok) return false;
  await syncMomentsToWorldbookIfNeeded();
  uiHooks.renderBountyView?.();
  uiHooks.updateDiscoverBadge?.();
  notify('info', '已放弃该委托');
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
    notify('success', '委托已完成，可前往「发现 → 地区委托」领取报酬');
  }
}

/**
 * 核销并领取委托赏金（状态锁死 completed，写入 `_贝币账本` 杜绝重复索酬）
 */
export async function claimBountyReward(bountyId, { manual = false } = {}) {
  const snap = getBountyStore().items.find((b) => b && b.id === bountyId);
  if (!snap) return false;
  if (snap.status === 'completed') { notify('info', '该委托已结清报酬'); return false; }
  if (snap.status !== 'ready_to_claim' && !(manual && snap.status === 'active')) return false;

  if (!snap.alreadyPaidInMainline) {
    const res = await applyWalletTransaction({
      delta: snap.reward,
      summary: `委托结清 #${snap.id} ${snap.title}`,
      category: 'bounty_reward',
      counterpart: snap.issuerName,
      refId: snap.id,
      mvuLine: `[委托已结清] #${snap.id} ${snap.title}(${snap.issuerName}) | +${formatShellCredits(snap.reward)}贝币 | 终端托管已入账，禁重复索酬`,
    });
    if (!res.ok) { notify('error', res.reason || '领赏失败'); return false; }
  }

  await mutateBountyStore((store) => {
    const item = store.items.find((b) => b && b.id === bountyId);
    if (!item) return;
    item.status = 'completed';
    item.completedAt = getCurrentGameTime();
    if (!item.completedNote) item.completedNote = manual ? '手动核销完成' : '已完成交付';
  });

  await syncMomentsToWorldbookIfNeeded();
  uiHooks.renderBountyView?.();
  uiHooks.updateDiscoverBadge?.();
  notify(
    'success',
    snap.alreadyPaidInMainline
      ? `委托 #${snap.id} 已核销（正文已结算，未重复入账）`
      : `已领取委托报酬 ${formatShellCredits(snap.reward)} 贝币`
  );
  return true;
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
