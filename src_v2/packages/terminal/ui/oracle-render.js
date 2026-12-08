/**
 * @file oracle-render.js
 * @description 故事神鱼视图渲染器与剪贴板/输入框交互辅助（零内联样式、统一头像与空态组件）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getOraclePersona } from '../data/oracle-prompts-data.js';
import { getHostDoc, getHostWin, getPlayerName } from '../core/host-env.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { getOraclePersonaAvatarUrl } from '../core/oracle-worldbook.js';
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

export function buildPatchHtml(item) {
  const patch = item.patch;
  if (!patch || !patch.found) return '';
  if (patch.doubleBlock) {
    return '<div class="fx-ora-warn-box">回复里出现了多个变量更新区块，为安全起见未提供一键应用，请重新检查。</div>';
  }
  const ops = Array.isArray(patch.ops) ? patch.ops : [];
  const dropped = Array.isArray(patch.dropped) ? patch.dropped : [];
  if (!ops.length && !dropped.length) return '';

  const rows = ops
    .map((op) => {
      const diff =
        op.op === 'remove'
          ? `删除（原值：${escHtml(formatValPreview(op.oldVal))}）`
          : op.op === 'move'
            ? `从 ${escHtml(op.from || '')} 移动`
            : `${escHtml(formatValPreview(op.oldVal))} → ${escHtml(formatValPreview(op.value))}`;
      return (
        `<div class="fx-ora-patch-row">` +
        `<span class="fx-ora-patch-op">${escHtml(op.op)}</span>` +
        `<span class="fx-ora-patch-path">${escHtml(op.path)}</span>：` +
        `<span class="fx-ora-patch-diff">${diff}</span></div>`
      );
    })
    .join('');

  const dropNote = dropped.length
    ? `<div class="fx-ora-warn-box">已自动跳过 ${dropped.length} 项不合规/只读操作：${escHtml(dropped.join('；'))}</div>`
    : '';

  const applyBtn = ops.length
    ? `<button type="button" class="fx-ora-act-btn is-primary" data-ora-action="apply-patch" data-ora-id="${escHtml(item.id)}"${patch.applied ? ' disabled' : ''}>${patch.applied ? '已应用' : '应用修改'}</button>`
    : '';
  const undoBtn = getOracleUndoStack().length > 0
    ? '<button type="button" class="fx-ora-act-btn" data-ora-action="undo-patch">撤销</button>'
    : '';

  return `<div class="fx-ora-patches">${rows}${dropNote}<div class="fx-ora-patch-acts">${applyBtn}${undoBtn}</div></div>`;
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

export function buildMessageHtml(item, idx, hiddenFromIdx, renderMd = renderOracleMarkdown) {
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
    `${buildPatchHtml(item)}${buildSuggestionsHtml(item)}` +
    `</div></div></div>`
  );
}

export function buildChaptersSheetBodyHtml(list, manualKeys) {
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
  const groups = new Map();
  for (const item of entries) {
    if (!groups.has(item.version)) groups.set(item.version, []);
    groups.get(item.version).push(item);
  }
  const listHtml = [...groups.entries()]
    .map(([ver, items]) => {
      const rows = items
        .map(
          (it) =>
            `<label class="fx-ora-ch-item">` +
            `<input type="checkbox" class="fx-ora-ch-cb" value="${escHtml(it.key)}"${selected.has(it.key) ? ' checked' : ''}>` +
            `<span><strong>${escHtml(it.key)}</strong> ${escHtml(it.title)}</span></label>`
        )
        .join('');
      return `<div><div class="fx-ora-ch-group-title">v${escHtml(ver)}</div>${rows}</div>`;
    })
    .join('');
  return (
    `<div class="fx-ora-sheet-body">` +
    `<div class="fx-ora-ch-tip">不勾选任何条目时默认自动跟随当前章；勾选后将把选中章节的完整内容发给神鱼参考。</div>` +
    `<div class="fx-ora-ch-list" id="fx-ora-ch-list">${listHtml}</div>` +
    `<div class="fx-ora-sheet-foot">` +
    `<button type="button" class="fx-ora-act-btn" data-ora-action="reset-chapters">恢复自动跟随</button>` +
    `<button type="button" class="fx-ora-act-btn is-fill" data-ora-action="save-chapters">确定</button>` +
    `</div></div>`
  );
}
