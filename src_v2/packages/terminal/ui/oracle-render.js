/**
 * @file oracle-render.js
 * @description 故事神鱼视图渲染器与剪贴板/输入框交互辅助（零内联样式、统一头像与空态组件）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { toSmartBool } from '../../../shared/utils/common.js';
import { getCompanionStatusList, getCompletedSideQuestsMap } from '../../../shared/contracts/companion.js';
import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { getOraclePersona } from '../data/oracle-prompts-data.js';
import { getHostDoc, getHostWin, getPlayerName } from '../core/host-env.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { getOraclePersonaAvatarUrl, resolveCurrentChapterInfo } from '../core/oracle-worldbook.js';
import { resolveActiveCompanionMap } from '../core/oracle-wb-helpers.js';
import { getOracleUndoStack } from '../core/oracle-mvu-patch.js';
import { getOracleConfig } from '../core/oracle-engine.js';
import { renderAvatarHtml } from './kit/avatar-media.js';
import { renderEmptyState } from './kit/list-widgets.js';
import { renderOracleMarkdown } from './oracle-markdown.js';

function formatValPreview(v) {
  if (v === undefined) return '无';
  if (v === null) return 'null';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 42 ? `${s.slice(0, 42)}…` : s;
}

function formatPatchDiff(op) {
  if (op.op === 'remove') return `删除（原值：${escHtml(formatValPreview(op.oldVal))}）`;
  if (op.op === 'move') return `从 ${escHtml(op.from || '')} 移动`;
  if (op.path === '/指令/开启支线' || op.path === '/指令/开启伴星') {
    if (op.value === null) return '清空指令';
    if (typeof op.value === 'string') {
      const ch = op.value.trim() || '未指定';
      return `开启支线「${escHtml(ch)}」`;
    }
    if (op.value && typeof op.value === 'object') {
      const ch = String(op.value.character || '').trim() || '未指定';
      const rawStep = op.value.stepIdx;
      const hasStep = typeof rawStep !== 'boolean' && rawStep !== null && rawStep !== undefined && String(rawStep).trim() !== '' && Number.isInteger(Number(rawStep)) && Number(rawStep) >= 0;
      const stepText = hasStep ? `（第 ${Number(rawStep) + 1} 幕）` : '';
      return `开启支线「${escHtml(ch)}」${escHtml(stepText)}`;
    }
  }
  if (op.path === '/指令/退出支线' || op.path === '/指令/退出伴星') {
    if (op.value === null) return '清空指令';
    if (op.value) {
      const done = typeof op.value === 'object' ? toSmartBool(op.value.markCompleted, false) : false;
      return done ? '退出当前支线并标记完成，返回主线' : '暂离当前支线并返回主线';
    }
  }
  if (op.path === '/指令/设置支线完成' || op.path === '/指令/设置伴星完成') {
    if (op.value === null) return '清空指令';
    if (op.value && typeof op.value === 'object') {
      const ch = String(op.value.character || '').trim() || '未指定';
      return toSmartBool(op.value.completed, false)
        ? `标记支线「${escHtml(ch)}」已完成`
        : `取消支线「${escHtml(ch)}」完成标记`;
    }
  }
  return `${escHtml(formatValPreview(op.oldVal))} → ${escHtml(formatValPreview(op.value))}`;
}

export function fillHostChatInput(text) {
  const doc = getHostDoc();
  const ta = doc?.getElementById('send_textarea');
  if (!ta) return false;
  const cur = String(ta.value || '');
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  ta.value = cur.trim() ? `${cur.replace(/\s+$/, '')}\n${trimmed}` : trimmed;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  try { ta.focus(); } catch { /* ignore */ }
  return true;
}

export async function copyTextSafe(text) {
  const hw = getHostWin();
  try {
    if (hw?.navigator?.clipboard?.writeText) {
      await hw.navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback */ }
  try {
    const doc = getHostDoc();
    if (!doc) return false;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    const ok = doc.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function buildPersonaAvatar(persona) {
  const name = persona?.shortName || '故事神鱼';
  return renderAvatarHtml({
    src: getOraclePersonaAvatarUrl(persona?.id),
    name,
    fallbackChar: '鱼',
    imgClass: 'fx-msg-avatar fx-ora-avatar-img',
    fallbackClass: 'fx-avatar-fallback fx-ora-avatar-fb',
  });
}

export function buildPatchHtml(item, { patchError = '', isApplying = false } = {}) {
  const patch = item.patch;
  if (!patch || !patch.found) return '';
  if (patch.doubleBlock) {
    return '<div class="fx-ora-warn-box">回复里出现了多个变量更新区块，为安全起见未提供一键应用，请重新检查。</div>';
  }
  const ops = Array.isArray(patch.ops) ? patch.ops : [];
  const dropped = Array.isArray(patch.dropped) ? patch.dropped : [];
  if (!ops.length && !dropped.length) return '';

  const rows = ops
    .map((op) => (
      `<div class="fx-ora-patch-row">` +
      `<span class="fx-ora-patch-op">${escHtml(op.op)}</span>` +
      `<span class="fx-ora-patch-path">${escHtml(op.path)}</span>：` +
      `<span class="fx-ora-patch-diff">${formatPatchDiff(op)}</span></div>`
    ))
    .join('');

  const dropNote = dropped.length
    ? `<div class="fx-ora-warn-box">已拦截 ${dropped.length} 项暂不可执行的操作：${escHtml(dropped.join('；'))}</div>`
    : '';
  const errorNote = patchError && !patch.applied
    ? `<div class="fx-ora-warn-box is-error" role="alert">${escHtml(patchError)}</div>`
    : '';

  const applyDisabled = patch.applied || isApplying;
  const applyLabel = patch.applied ? '已应用' : isApplying ? '应用中...' : '应用修改';
  const applyBtn = ops.length
    ? `<button type="button" class="fx-ora-act-btn is-primary" data-ora-action="apply-patch" data-ora-id="${escHtml(item.id)}"${applyDisabled ? ' disabled' : ''}>${applyLabel}</button>`
    : '';
  const undoBtn = getOracleUndoStack().length > 0
    ? '<button type="button" class="fx-ora-act-btn" data-ora-action="undo-patch">撤销</button>'
    : '';
  const actsHtml = applyBtn || undoBtn ? `<div class="fx-ora-patch-acts">${applyBtn}${undoBtn}</div>` : '';

  return `<div class="fx-ora-patches">${rows}${dropNote}${errorNote}${actsHtml}</div>`;
}

export function buildSuggestionsHtml(item) {
  const list = Array.isArray(item.suggestions) ? item.suggestions : [];
  if (!list.length) return '';
  const cards = list
    .map(
      (sug, idx) =>
        `<div class="fx-ora-sug-card">` +
        `<div class="fx-ora-sug-head"><span class="fx-ora-sug-title">${escHtml(sug.title)}</span></div>` +
        `<div class="fx-ora-sug-text">${escHtml(sug.text)}</div>` +
        `<div class="fx-ora-sug-btns">` +
        `<button type="button" class="fx-ora-act-btn is-fill" data-ora-action="fill-input" data-ora-id="${escHtml(item.id)}" data-ora-idx="${idx}">填入输入框</button>` +
        `<button type="button" class="fx-ora-act-btn" data-ora-action="copy-sug" data-ora-id="${escHtml(item.id)}" data-ora-idx="${idx}">复制</button>` +
        `<button type="button" class="fx-ora-act-btn" data-ora-action="enable-guard" data-ora-id="${escHtml(item.id)}" data-ora-idx="${idx}">柔和拉回 (3轮)</button>` +
        `</div></div>`
    )
    .join('');
  return `<div class="fx-ora-sugs">${cards}</div>`;
}

export function buildWelcomeHtml(renderMd = renderOracleMarkdown) {
  const cfg = getOracleConfig();
  const persona = getOraclePersona(cfg.personaId);
  const name = persona.shortName || '故事神鱼';
  return (
    `<div class="fx-msg-row other">` +
    buildPersonaAvatar(persona) +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(name)}</span></div>` +
    `<div class="fx-msg-bubble fx-ora-bubble"><div class="fx-ora-md-body">${renderMd(persona.greeting)}</div></div>` +
    `</div></div>`
  );
}

export function buildTypingBubbleHtml() {
  const cfg = getOracleConfig();
  const persona = getOraclePersona(cfg.personaId);
  const name = persona.shortName || '故事神鱼';
  return (
    `<div class="fx-msg-row other fx-typing-row fx-anim-fade-up">` +
    buildPersonaAvatar(persona) +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(name)}</span></div>` +
    `<div class="fx-msg-bubble fx-ora-typing-bubble">` +
    `<div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div>` +
    `</div></div></div>`
  );
}

export function buildMessageHtml(item, idx, hiddenFromIdx, renderMd = renderOracleMarkdown, patchOpts = {}) {
  const isHidden = idx < hiddenFromIdx;
  const hiddenIcon = isHidden
    ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="不会进入神鱼上下文：超出「附带神鱼聊天上下文条数」范围"></i>'
    : '';
  const delBtnHtml = `<i class="fa-solid fa-trash-can fx-msg-delete" data-ora-action="delete-msg" data-ora-id="${escHtml(item.id)}" title="删除该记录"></i>`;
  if (item.role === 'user') {
    const userName = getPlayerName();
    const userAvatar = getFxUserProfile().avatar;
    const avatarHtml = userAvatar
      ? renderAvatarHtml({
          src: userAvatar,
          name: userName,
          fallbackChar: '我',
          imgClass: 'fx-msg-avatar fx-msg-avatar-mine',
          fallbackClass: 'fx-avatar-fallback fx-ora-avatar-fb is-mine',
        })
      : '';
    return (
      `<div class="fx-msg-row mine">` +
      avatarHtml +
      `<div class="fx-msg-wrapper mine">` +
      `<div class="fx-msg-sender mine"><div class="fx-msg-actions">${delBtnHtml}</div>${hiddenIcon}<span>${escHtml(userName)}</span></div>` +
      `<div class="fx-msg-bubble">${escHtml(item.text || '')}</div>` +
      `</div></div>`
    );
  }
  const autoTag = item.auto ? '<span class="fx-ora-tag">自动检查</span>' : '';
  const persona = getOraclePersona(item.personaId || getOracleConfig().personaId);
  return (
    `<div class="fx-msg-row other">` +
    buildPersonaAvatar(persona) +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(persona.shortName)}</span>${autoTag}${hiddenIcon}<div class="fx-msg-actions">${delBtnHtml}</div></div>` +
    `<div class="fx-msg-bubble fx-ora-bubble">` +
    `<div class="fx-ora-md-body">${renderMd(item.reply || '')}</div>` +
    `${buildPatchHtml(item, patchOpts)}${buildSuggestionsHtml(item)}` +
    `</div></div></div>`
  );
}

function syncOracleHiddenTags(streamEl, fromIdx, toIdx) {
  const rows = Array.from(streamEl.children).filter((el) => el.classList?.contains('fx-msg-row') && !el.classList?.contains('fx-typing-row'));
  const iconHtml = '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="不会进入神鱼上下文：超出「附带神鱼聊天上下文条数」范围"></i>';
  for (let i = Math.max(0, fromIdx); i < Math.min(toIdx, rows.length); i++) {
    const senderEl = rows[i]?.querySelector?.('.fx-msg-sender');
    if (!senderEl || senderEl.querySelector('.fx-msg-hidden-tag')) continue;
    const actionsEl = senderEl.querySelector('.fx-msg-actions');
    if (actionsEl) actionsEl.insertAdjacentHTML(senderEl.classList.contains('mine') ? 'afterend' : 'beforebegin', iconHtml);
  }
}

/** 增量或全量同步神鱼消息流 DOM，并返回最新渲染签名快照 */
export function renderOracleStream(streamEl, prev, { logs, histLimit, personaId, undoCount, busy, applyingPatchIds, patchErrorById }) {
  const hiddenFromIdx = Math.max(0, logs.length - histLimit);
  const msgOpts = (it) => ({ patchError: patchErrorById.get(it?.id) || '', isApplying: applyingPatchIds.has(it?.id) });
  const sig = `${personaId}|${histLimit}|${undoCount}|${busy ? 1 : 0}|${logs.map((it) => `${it?.id}:${it?.patch?.applied ? 1 : 0}:${applyingPatchIds.has(it?.id) ? 1 : 0}:${patchErrorById.get(it?.id) || ''}`).join(',')}`;
  if (sig === prev.sig && streamEl.children.length > 0) return prev;

  const canAppend = typeof streamEl.insertAdjacentHTML === 'function' && streamEl.children.length > 0 && prev.ids.length > 0
    && logs.length >= prev.ids.length && prev.personaId === personaId && prev.undoCount === undoCount
    && prev.ids.every((id, i) => logs[i]?.id === id
      && Boolean(logs[i]?.patch?.applied) === prev.applied[i]
      && applyingPatchIds.has(id) === Boolean(prev.applying?.[i])
      && (patchErrorById.get(id) || '') === (prev.errors?.[i] || ''));

  if (canAppend) {
    streamEl.querySelector('.fx-typing-row')?.remove();
    if (hiddenFromIdx > prev.hiddenFromIdx) syncOracleHiddenTags(streamEl, prev.hiddenFromIdx, hiddenFromIdx);
    const appendParts = logs.slice(prev.ids.length).map((it, k) => buildMessageHtml(it, prev.ids.length + k, hiddenFromIdx, renderOracleMarkdown, msgOpts(it)));
    if (busy) appendParts.push(buildTypingBubbleHtml());
    if (appendParts.length) streamEl.insertAdjacentHTML('beforeend', appendParts.join(''));
    if (logs.length > prev.ids.length || busy) streamEl.scrollTop = streamEl.scrollHeight;
  } else {
    const prevScrollTop = streamEl.scrollTop;
    const keepScroll = prev.ids.length > 0 && logs.length === prev.ids.length;
    const parts = logs.length ? logs.map((it, idx) => buildMessageHtml(it, idx, hiddenFromIdx, renderOracleMarkdown, msgOpts(it))) : [buildWelcomeHtml(renderOracleMarkdown)];
    if (busy) parts.push(buildTypingBubbleHtml());
    streamEl.innerHTML = parts.join('');
    streamEl.scrollTop = keepScroll ? prevScrollTop : streamEl.scrollHeight;
  }
  return {
    sig, ids: logs.map((x) => x?.id), applied: logs.map((x) => Boolean(x?.patch?.applied)),
    applying: logs.map((x) => applyingPatchIds.has(x?.id)), errors: logs.map((x) => patchErrorById.get(x?.id) || ''),
    hiddenFromIdx, undoCount, personaId, busy,
  };
}

function buildChapterItemRow(it, selected) {
  return (
    `<label class="fx-ora-ch-item">` +
    `<input type="checkbox" class="fx-ora-ch-cb" value="${escHtml(it.key)}"${selected.has(it.key) ? ' checked' : ''}>` +
    `<span><strong>${escHtml(it.key)}</strong> ${escHtml(it.title)}</span></label>`
  );
}

export function buildChaptersSheetBodyHtml(list, manualKeys, statData = null) {
  const entries = Array.isArray(list) ? list : [];
  if (!entries.length) {
    return (
      `<div class="fx-ora-sheet-body">` +
      `<div class="fx-ora-ch-list" id="fx-ora-ch-list">${renderEmptyState({
        title: '暂无剧情条目',
        desc: '当前绑定世界书里没有找到 ✍️ 剧情条目。',
        compact: true,
      })}</div>` +
      `<div class="fx-ora-sheet-foot"><button type="button" class="fx-ora-act-btn is-fill" data-dialog-close="1">关闭</button></div>` +
      `</div>`
    );
  }
  const selected = new Set(Array.isArray(manualKeys) ? manualKeys : []);
  const mainGroups = new Map();
  const sideGroups = new Map();
  for (const item of entries) {
    if (item.isCompanion) {
      const sk = item.companionCharacter || item.title || item.key;
      if (!sideGroups.has(sk)) {
        sideGroups.set(sk, { label: item.companionDisplayName || sk, items: [] });
      }
      sideGroups.get(sk).items.push(item);
    } else {
      if (!mainGroups.has(item.version)) mainGroups.set(item.version, []);
      mainGroups.get(item.version).push(item);
    }
  }

  const sideStatusByKey = new Map();
  if (statData && sideGroups.size > 0) {
    const cur = resolveCurrentChapterInfo(statData, resolveActiveStoryMap([]), entries);
    const activeChar = cur.sideQuest?.character || '';
    const statusList = getCompanionStatusList(
      cur.mainlineVersion,
      resolveActiveCompanionMap(),
      getCompletedSideQuestsMap(statData),
      { isPostScript: cur.mainlineIsPostScript }
    );
    for (const sq of statusList) {
      const meta = activeChar && sq.character === activeChar
        ? { text: '进行中', cls: 'is-active' }
        : sq.completed
          ? { text: '已完成', cls: 'is-done' }
          : sq.unlocked
            ? { text: '已解锁', cls: 'is-unlocked' }
            : null;
      if (meta) sideStatusByKey.set(sq.character, meta);
    }
  }

  const sections = [];
  if (mainGroups.size > 0) {
    const mainHtml = [...mainGroups.entries()]
      .map(([ver, items]) => (
        `<div class="fx-ora-ch-group"><div class="fx-ora-ch-group-title">v${escHtml(ver)}</div>` +
        `${items.map((it) => buildChapterItemRow(it, selected)).join('')}</div>`
      ))
      .join('');
    sections.push(`<div class="fx-ora-ch-sec-hdr">主线章节</div>${mainHtml}`);
  }
  if (sideGroups.size > 0) {
    const sideHtml = [...sideGroups.entries()]
      .map(([sk, grp]) => {
        const badgeMeta = sideStatusByKey.get(sk);
        const badge = badgeMeta
          ? `<span class="fx-ora-ch-badge ${badgeMeta.cls}">${escHtml(badgeMeta.text)}</span>`
          : '';
        return (
          `<div class="fx-ora-ch-group"><div class="fx-ora-ch-group-title is-side"><span>${escHtml(grp.label)}</span>${badge}</div>` +
          `${grp.items.map((it) => buildChapterItemRow(it, selected)).join('')}</div>`
        );
      })
      .join('');
    sections.push(`<div class="fx-ora-ch-sec-hdr">支线任务</div>${sideHtml}`);
  }

  return (
    `<div class="fx-ora-sheet-body">` +
    `<div class="fx-ora-ch-tip">不勾选时自动按当前主线或支线跟随；勾选后将把选中条目的完整内容发给神鱼参考。</div>` +
    `<div class="fx-ora-ch-list" id="fx-ora-ch-list">${sections.join('')}</div>` +
    `<div class="fx-ora-sheet-foot">` +
    `<button type="button" class="fx-ora-act-btn" data-ora-action="reset-chapters">恢复自动跟随</button>` +
    `<button type="button" class="fx-ora-act-btn is-fill" data-ora-action="save-chapters">确定</button>` +
    `</div></div>`
  );
}
