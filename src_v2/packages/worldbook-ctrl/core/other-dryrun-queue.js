/**
 * @file other-dryrun-queue.js
 * @description 📖「条目」标签页防抖合并写队列、世界书干跑触发检测 (getWorldInfoPrompt) 与 Token 预估
 */

import {
  getHostDoc,
  toast,
  resolveHelperFn,
  updateWorldbookQueued,
  getContextSafe,
  getSillyTavernObj,
  getSendTextareaValue,
  getChatMessagesSafe,
} from './host-env.js';
import { OTHER_ENTRIES_STATE } from './state.js';

function listenSandboxEvent(eventName, handler) {
  const evtOn = typeof eventOn === 'function' ? eventOn : globalThis.eventOn;
  if (typeof evtOn !== 'function') return () => {};
  try {
    const sub = evtOn(eventName, handler);
    return () => {
      try {
        if (sub && typeof sub.stop === 'function') sub.stop();
        else if (typeof eventRemoveListener === 'function') eventRemoveListener(eventName, handler);
        else if (typeof globalThis.eventRemoveListener === 'function') {
          globalThis.eventRemoveListener(eventName, handler);
        } else if (typeof globalThis.eventOff === 'function') {
          globalThis.eventOff(eventName, handler);
        }
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

const POISON_STRIP_RE =
  /<%_\s*if\s*\([^%]*?\)\s*\{\s*_%>(?:(?!<%)[\s\S])*?834\.194[\s\S]*?<%_\s*\}\s*%>/g;
const POISON_STRIP_UNDERSCORE_RE =
  /<%_\s*if\s*\([^%]*?\)\s*\{\s*_%>(?:(?!<%)[\s\S])*?834\.194[\s\S]*?<%_\s*\}\s*_%>/g;

/**
 * 3 秒防抖合并写队列（乐观 UI 失败时通过 onRollback 恢复行样式）
 */
export function queueOtherEntryWrite(book, uid, to, from, onRollback) {
  const st = OTHER_ENTRIES_STATE;
  if (!st._pendingWrites[book]) st._pendingWrites[book] = {};
  const cur = st._pendingWrites[book][uid];
  st._pendingWrites[book][uid] = { from: cur ? cur.from : from, to };
  clearTimeout(st._writeTimer);
  st._writeTimer = setTimeout(() => flushOtherEntryWrites(onRollback), 3000);
}

export async function flushOtherEntryWrites(onRollback) {
  const st = OTHER_ENTRIES_STATE;
  st._writeTimer = null;
  const pw = st._pendingWrites || {};
  st._pendingWrites = {};

  for (const book of Object.keys(pw)) {
    const uidMap = pw[book];
    try {
      await updateWorldbookQueued(book, (entries) =>
        entries.map((en) =>
          uidMap[en.uid] !== undefined ? { ...en, enabled: uidMap[en.uid].to } : en
        )
      );
    } catch (err) {
      for (const uStr of Object.keys(uidMap)) {
        const uid = Number(uStr);
        const rec = uidMap[uStr];
        const ae = st.allEntries.find((x) => x.uid === uid);
        if (ae) {
          ae.enabled = rec.from;
          if (typeof onRollback === 'function') onRollback(uid, ae);
        }
      }
      st.classified.forEach((ci) => {
        if (!ci.isChar) return;
        if (ci.allUids.some((u) => uidMap[u] !== undefined)) {
          ci.entry.enabled = ci.allUids.some((u) => {
            const ae = st.allEntries.find((x) => x.uid === u);
            return ae && ae.enabled;
          });
          if (typeof onRollback === 'function') onRollback(ci.entry.uid, ci.entry);
        }
      });
      toast('error', '保存失败: ' + err.message);
    }
  }
}

async function fastEstimateTokens(inputText) {
  let text = '';
  try {
    const getPresetFn =
      typeof getPreset === 'function' ? getPreset : resolveHelperFn('getPreset');
    if (typeof getPresetFn === 'function') {
      const p = getPresetFn('in_use');
      if (p && p.prompts) {
        text +=
          p.prompts
            .filter(
              (x) =>
                x.enabled && ['main', 'nsfw', 'jailbreak', 'enhanceDefinitions'].includes(x.id)
            )
            .map((x) => x.content || '')
            .join('\n') + '\n';
      }
    }
  } catch {
    // ignore
  }
  try {
    const getCurCharFn =
      typeof getCurrentCharacterName === 'function'
        ? getCurrentCharacterName
        : resolveHelperFn('getCurrentCharacterName');
    const getCharFn =
      typeof getCharacter === 'function' ? getCharacter : resolveHelperFn('getCharacter');
    if (typeof getCurCharFn === 'function' && typeof getCharFn === 'function') {
      const cn = getCurCharFn();
      if (cn) {
        const ch = await getCharFn(cn);
        if (ch) {
          text += `${ch.description || ''}\n${ch.personality || ''}\n${ch.scenario || ''}\n`;
        }
      }
    }
  } catch {
    // ignore
  }
  try {
    const recentMsgs = getChatMessagesSafe(-8);
    if (Array.isArray(recentMsgs) && recentMsgs.length > 0) {
      text += recentMsgs.map((m) => `${m.name}: ${m.message}`).join('\n') + '\n';
    }
  } catch {
    // ignore
  }

  const trigEntries = OTHER_ENTRIES_STATE.allEntries.filter(
    (x) =>
      OTHER_ENTRIES_STATE.triggeredUids.has(x.uid) &&
      !String(x.content || '').includes('834.194')
  );
  text += trigEntries.map((x) => x.content || '').join('\n') + '\n';
  text = text.replace(POISON_STRIP_UNDERSCORE_RE, '').replace(POISON_STRIP_RE, '');

  const stObj = getSillyTavernObj();
  if (inputText) {
    text += `${stObj ? stObj.name1 : 'User'}: ${inputText}\n`;
  }
  if (stObj && typeof stObj.getTokenCountAsync === 'function') {
    return await stObj.getTokenCountAsync(text);
  }
  return '估算跳过';
}

async function estimateTriggeredTokens(ctx, inputText) {
  try {
    const generate = ctx && ctx.generate;
    if (generate && generate.name === 'safeGenerate') {
      return await fastEstimateTokens(inputText);
    }

    let lastText = '';
    const handlePromptReady = (ev) => {
      const d = ev.detail || ev;
      const arr = (d && (d.chat || d.prompt)) || [];
      lastText = Array.isArray(arr)
        ? arr
            .map((x) =>
              typeof x === 'object' ? x.content || `${x.name}: ${x.mes}` : String(x)
            )
            .join('\n')
        : String(arr);
    };

    const hostDoc = getHostDoc();
    if (hostDoc) hostDoc.addEventListener('chat_completion_prompt_ready', handlePromptReady);
    const stopPromptReady = listenSandboxEvent('chat_completion_prompt_ready', handlePromptReady);

    try {
      await Promise.race([
        generate ? generate('normal', {}, true) : Promise.reject(new Error('no generate')),
        new Promise((_, rej) => setTimeout(() => rej(new Error('GEN_TIMEOUT')), 15000)),
      ]);
    } catch (e) {
      if (String(e.message) === 'GEN_TIMEOUT') return '计算超时';
      return await fastEstimateTokens(inputText);
    } finally {
      if (hostDoc) hostDoc.removeEventListener('chat_completion_prompt_ready', handlePromptReady);
      stopPromptReady();
    }

    lastText = lastText.replace(POISON_STRIP_UNDERSCORE_RE, '').replace(POISON_STRIP_RE, '');
    const stObj = getSillyTavernObj();
    if (stObj && typeof stObj.getTokenCountAsync === 'function' && lastText) {
      return await stObj.getTokenCountAsync(lastText);
    }
    return '已检测';
  } catch (e) {
    console.error('[WuWa OtherEntries] token estimate failed:', e);
    return '计算失败';
  }
}

export async function runOtherEntriesDetection(onRenderProgress) {
  const st = OTHER_ENTRIES_STATE;
  st.isDetecting = true;
  st.triggeredUids = new Set();
  st.triggeredTokenCount = null;
  if (typeof onRenderProgress === 'function') onRenderProgress();

  try {
    const ctx = getContextSafe();
    const getWI = ctx && ctx.getWorldInfoPrompt;
    if (!getWI) {
      toast('error', '无法获取 getWorldInfoPrompt 接口');
      return;
    }

    const stObj = getSillyTavernObj();
    const chat = ctx && ctx.chat ? ctx.chat.slice() : [];
    const mock = chat.map((m) => {
      if (typeof m === 'string') return m;
      if (m && typeof m.mes !== 'undefined') {
        let nm = m.name;
        if (!nm && stObj) nm = m.is_user ? stObj.name1 : stObj.name2;
        return nm ? `${nm}: ${m.mes}` : String(m.mes);
      }
      return String(m);
    });

    const inputText = getSendTextareaValue().trim();
    if (inputText) {
      const uname = stObj ? stObj.name1 : 'User';
      mock.push(`${uname}: ${inputText}`);
    }
    mock.reverse();
    mock.__isMock = true;

    const activatedUids = new Set();
    const collector = (ev) => {
      const detail = ev.detail || ev;
      if (Array.isArray(detail)) {
        for (const item of detail) {
          if (item && item.uid != null) activatedUids.add(item.uid);
        }
      }
    };

    const hostDoc = getHostDoc();
    if (hostDoc) hostDoc.addEventListener('world_info_activated', collector);
    const stopWiActivated = listenSandboxEvent('world_info_activated', collector);

    const timeoutErr = new Error('DRY_RUN_TIMEOUT');
    try {
      await Promise.race([
        getWI.call(ctx, mock, 1000000, false, { trigger: 'wuwa_other_dry_run' }),
        new Promise((_, rej) => setTimeout(() => rej(timeoutErr), 10000)),
      ]);
    } catch (e) {
      if (e === timeoutErr) {
        toast('error', '世界书检测超时（10s）');
        return;
      }
      console.error('[WuWa OtherEntries] WI dry run failed:', e);
      toast('error', '世界书检测出错：' + e.message);
      return;
    } finally {
      if (hostDoc) hostDoc.removeEventListener('world_info_activated', collector);
      stopWiActivated();
    }

    if (st.hiddenUids) {
      st.hiddenUids.forEach((u) => activatedUids.delete(u));
    }
    st.triggeredUids = activatedUids;
    st.triggeredTokenCount = await estimateTriggeredTokens(ctx, inputText);
    const n = activatedUids.size;
    if (n === 0) {
      toast('info', '本轮无条目被触发。');
    } else {
      toast(
        'success',
        `检测到 ${n} 个条目被触发${st.triggeredTokenCount !== null ? '，预估 Token: ' + st.triggeredTokenCount : ''}`
      );
    }
    st.showOnlyTriggered = n > 0;
  } catch (e) {
    console.error('[WuWa OtherEntries] detection failed:', e);
    toast('error', '检测失败：' + e.message);
  } finally {
    st.isDetecting = false;
    if (typeof onRenderProgress === 'function') onRenderProgress(true);
  }
}
