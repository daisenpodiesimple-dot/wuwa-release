/**
 * @file oracle-tab-ui.js
 * @description 发现页「故事神鱼」挂载、Markdown对话流、即时发送与正在输入动画、自选章节与一键填入主对话框
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { getOraclePersona } from '../data/oracle-prompts-data.js';
import {
  getHostDoc,
  getHostWin,
  getJQ,
  notify,
  hostConfirm,
  getPlayerName,
} from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { enqueueTask } from '../core/task-queue.js';
import {
  getOraclePersonaAvatarUrl,
  loadStoryWorldbookCatalog,
  resolveCurrentChapterInfo,
} from '../core/oracle-worldbook.js';
import {
  getOracleUndoStack,
  applyOracleJsonPatch,
  undoLastOraclePatch,
} from '../core/oracle-mvu-patch.js';
import {
  getOracleConfig,
  getOracleLogs,
  deleteOracleLogById,
  setOracleLogApplied,
  appendUserOracleMessage,
  getOracleManualChapters,
  saveOracleManualChapters,
  getOracleChatMeta,
  saveOracleChatMeta,
  isOracleQueuedOrRunning,
  getOracleGuard,
  setOracleGuard,
  clearOracleGuard,
  syncOracleGuardInjection,
} from '../core/oracle-engine.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { syncOracleAutoCheckTip, bindOracleAutoCheckTipEvents } from './oracle-settings-ui.js';
import { openFxSheet, closeFxSheet, isFxSheetOpen } from './kit/overlay.js';
import { renderOracleMarkdown } from './kit/oracle-markdown.js';
import oracleHtml from './templates/oracle.html';

function formatValPreview(v) {
  if (v === undefined) return '无';
  if (v === null) return 'null';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 42 ? `${s.slice(0, 42)}…` : s;
}

function fillHostChatInput(text) {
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

async function copyTextSafe(text) {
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

export function refreshOracleDiscoverDot() {
  const p$ = getJQ();
  const $dot = p$ && p$('#fx-discover-oracle-dot');
  if (!$dot || !$dot.length) return;
  $dot.toggle(Boolean(getOracleChatMeta()?.hasUnread));
}

const ORACLE_HEADER_SIGN = '感谢 @Prince 授权「故事神谕」插件';

function isInOracleMainView() {
  return (
    !uiState.activeOverlayView &&
    uiState.activeRootTab === 'discover' &&
    uiState.activeDiscoverSubView === 'oracle'
  );
}

function syncOracleHeaderSign() {
  if (!isInOracleMainView()) return;
  const p$ = getJQ();
  const $sign = p$ && p$('#fx-header-sign');
  if (!$sign || !$sign.length) return;
  $sign.text(ORACLE_HEADER_SIGN).show().removeClass('fx-marquee');
  setTimeout(() => {
    if (!isInOracleMainView()) return;
    const domNode = $sign[0];
    if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
      $sign
        .html(
          `<div class="fx-marquee-content"><span>${escHtml(ORACLE_HEADER_SIGN)}</span><span style="padding-left:30px;">${escHtml(ORACLE_HEADER_SIGN)}</span></div>`
        )
        .addClass('fx-marquee');
    }
  }, 300);
}

function renderTopBar() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-oracle').length) return;
  const stat = readLatestMvuData(-1)?.stat_data || null;
  const cur = resolveCurrentChapterInfo(stat, resolveActiveStoryMap([]), []);
  p$('#fx-ora-chapter').text(cur.display || '当前章节');

  const cfg = getOracleConfig();
  const manual = getOracleManualChapters();
  p$('#fx-ora-fed-pill').text(manual.length > 0 ? `自选 ${manual.length} 章` : `自动 ±${cfg.versionWindow || 1}`);

  syncOracleGuardInjection();
  p$('#fx-ora-guard-bar').toggle(Boolean(getOracleGuard()));

  const undoCount = getOracleUndoStack().length;
  p$('#fx-ora-undo-top').toggle(undoCount > 0).text(`撤销上次修改 (${undoCount})`);
}

function buildPatchHtml(item) {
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

function buildSuggestionsHtml(item) {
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

function buildWelcomeHtml() {
  const cfg = getOracleConfig();
  const persona = getOraclePersona(cfg.personaId);
  const avatarUrl = getOraclePersonaAvatarUrl(persona.id);
  const name = persona.shortName || '故事神鱼';
  return (
    `<div class="fx-msg-row other">` +
    `<img src="${escHtml(avatarUrl)}" class="fx-msg-avatar fx-ora-avatar-img" alt="">` +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(name)}</span></div>` +
    `<div class="fx-msg-bubble fx-ora-bubble"><div class="fx-ora-md-body">${renderOracleMarkdown(persona.greeting)}</div></div>` +
    `</div></div>`
  );
}

function buildTypingBubbleHtml() {
  const cfg = getOracleConfig();
  const persona = getOraclePersona(cfg.personaId);
  const avatarUrl = getOraclePersonaAvatarUrl(persona.id);
  const name = persona.shortName || '故事神鱼';
  return (
    `<div class="fx-msg-row other fx-typing-row fx-anim-fade-up">` +
    `<img src="${escHtml(avatarUrl)}" class="fx-msg-avatar fx-ora-avatar-img" alt="">` +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(name)}</span></div>` +
    `<div class="fx-msg-bubble" style="display:flex;align-items:center;height:34px;">` +
    `<div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div>` +
    `</div></div></div>`
  );
}

function buildMessageHtml(item, idx, hiddenFromIdx) {
  const isHidden = idx < hiddenFromIdx;
  const hiddenIcon = isHidden
    ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="不会进入神鱼上下文：超出「附带神鱼聊天上下文条数」范围"></i>'
    : '';
  const delBtnHtml = `<i class="fa-solid fa-trash-can fx-msg-delete" data-ora-action="delete-msg" data-ora-id="${escHtml(item.id)}" title="删除该记录"></i>`;
  if (item.role === 'user') {
    const userName = getPlayerName();
    const userAvatar = getFxUserProfile().avatar;
    const avatarHtml = userAvatar
      ? `<img src="${escHtml(userAvatar)}" class="fx-msg-avatar fx-msg-avatar-mine" alt="">`
      : '';
    return (
      `<div class="fx-msg-row mine">` +
      `${avatarHtml}` +
      `<div class="fx-msg-wrapper mine">` +
      `<div class="fx-msg-sender mine"><div class="fx-msg-actions">${delBtnHtml}</div>${hiddenIcon}<span>${escHtml(userName)}</span></div>` +
      `<div class="fx-msg-bubble">${escHtml(item.text || '')}</div>` +
      `</div></div>`
    );
  }
  const autoTag = item.auto ? '<span class="fx-ora-tag">自动检查</span>' : '';
  const persona = getOraclePersona(item.personaId || getOracleConfig().personaId);
  const avatarUrl = getOraclePersonaAvatarUrl(persona.id);
  return (
    `<div class="fx-msg-row other">` +
    `<img src="${escHtml(avatarUrl)}" class="fx-msg-avatar fx-ora-avatar-img" alt="">` +
    `<div class="fx-msg-wrapper other">` +
    `<div class="fx-msg-sender"><span>${escHtml(persona.shortName)}</span>${autoTag}${hiddenIcon}<div class="fx-msg-actions">${delBtnHtml}</div></div>` +
    `<div class="fx-msg-bubble fx-ora-bubble">` +
    `<div class="fx-ora-md-body">${renderOracleMarkdown(item.reply || '')}</div>` +
    `${buildPatchHtml(item)}${buildSuggestionsHtml(item)}` +
    `</div></div></div>`
  );
}

export function renderOracleView() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-oracle').length) return;
  if (getOracleChatMeta()?.hasUnread) {
    saveOracleChatMeta({ hasUnread: false }).then(() => refreshOracleDiscoverDot()).catch(() => {});
  }
  syncOracleHeaderSign();
  syncOracleAutoCheckTip();
  renderTopBar();
  const $stream = p$('#fx-ora-stream');
  const logs = getOracleLogs();
  const cfg = getOracleConfig();
  const histLimit = Math.max(0, Math.min(30, Number(cfg.oracleHistoryCount ?? 6) || 0));
  const hiddenFromIdx = Math.max(0, logs.length - histLimit);
  const busy = isOracleQueuedOrRunning();
  const parts = logs.length ? logs.map((it, idx) => buildMessageHtml(it, idx, hiddenFromIdx)) : [buildWelcomeHtml()];
  if (busy) parts.push(buildTypingBubbleHtml());
  $stream.html(parts.join(''));
  const el = $stream[0];
  if (el) el.scrollTop = el.scrollHeight;

  p$('#fx-ora-send-btn').prop('disabled', busy).text(busy ? '处理中...' : '发送');
}

export function handleOracleBack() {
  if (isFxSheetOpen('#fx-ora-chapters-sheet')) { closeFxSheet('#fx-ora-chapters-sheet'); return true; }
  return false;
}

async function openChaptersSheet() {
  const p$ = getJQ();
  if (!p$) return;
  const { list } = await loadStoryWorldbookCatalog();
  const selected = new Set(getOracleManualChapters());
  if (!list.length) {
    p$('#fx-ora-ch-list').html('<div class="fx-ora-ch-tip" style="text-align:center;padding:24px 0;">当前绑定世界书里没有找到 ✍️ 剧情条目。</div>');
    openFxSheet('#fx-ora-chapters-sheet');
    return;
  }
  const groups = new Map();
  for (const item of list) {
    if (!groups.has(item.version)) groups.set(item.version, []);
    groups.get(item.version).push(item);
  }
  const html = [...groups.entries()]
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
  p$('#fx-ora-ch-list').html(html);
  openFxSheet('#fx-ora-chapters-sheet');
}

let oracleSubmitting = false;

async function submitOracleTask(mode, promptText) {
  if (oracleSubmitting || isOracleQueuedOrRunning()) {
    notify('info', '故事神鱼正在处理中，请稍候', undefined, '故事神鱼');
    return;
  }
  oracleSubmitting = true;
  try {
    await appendUserOracleMessage(mode, promptText);
    renderOracleView();
    await enqueueTask({
      type: 'oracle',
      charKey: 'oracle',
      _priorityHead: true,
      payload: { mode, prompt: promptText, auto: false, userPreAppended: true },
    });
    renderOracleView();
  } finally {
    oracleSubmitting = false;
  }
}

export function mountAndBindOracleUI() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  const holder = doc.createElement('div');
  holder.innerHTML = oracleHtml;
  const tplCell = holder.querySelector('#fx-tpl-oracle-discover-cell');
  const tplMe = holder.querySelector('#fx-tpl-oracle-me-cell');
  const tplHdr = holder.querySelector('#fx-tpl-oracle-hdr-btns');
  const tplViews = holder.querySelector('#fx-tpl-oracle-views');

  if (tplCell) {
    p$('#fx-view-discover .fx-discover-empty').remove();
    const $list = p$('#fx-view-discover .fx-discover-list');
    if ($list.length) $list.append(tplCell.innerHTML);
    else p$('#fx-view-discover').append(`<div class="fx-discover-list">${tplCell.innerHTML}</div>`);
  }
  if (tplMe) {
    const $btyBtn = p$('#fx-me-open-bounty');
    if ($btyBtn.length) $btyBtn.after(tplMe.innerHTML);
  }
  if (tplHdr) p$('#fx-float-close-btn').before(tplHdr.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-oracle').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');

  p$('#fx-discover-open-oracle').on('click', () => {
    uiState.activeOverlayView = null;
    uiState.activeRootTab = 'discover';
    uiState.activeDiscoverSubView = 'oracle';
    syncHeaderAndViews();
  });

  p$('#fx-me-open-oracle').on('click', () => uiHooks.openOracleSettingsView?.());
  p$('#fx-oracle-settings-btn').on('click', (e) => {
    e.stopPropagation();
    uiHooks.openOracleSettingsView?.();
  });

  p$('#fx-view-oracle')
    .on('click', '[data-ora-quick]', function () {
      const mode = p$(this).attr('data-ora-quick') || 'check_plot';
      submitOracleTask(mode, '');
    })
    .on('click', '[data-ora-action]', async function () {
      const act = p$(this).attr('data-ora-action');
      if (act === 'send') {
        const $inp = p$('#fx-ora-input');
        const q = String($inp.val() || '').trim();
        if (!q) return;
        $inp.val('');
        await submitOracleTask('chat', q);
      } else if (act === 'open-chapters') {
        await openChaptersSheet();
      } else if (act === 'save-chapters') {
        const keys = [];
        p$('#fx-ora-ch-list .fx-ora-ch-cb:checked').each(function () {
          keys.push(String(p$(this).val() || ''));
        });
        await saveOracleManualChapters(keys);
        closeFxSheet('#fx-ora-chapters-sheet');
        renderTopBar();
        notify('success', keys.length ? `已自选 ${keys.length} 个剧情条目` : '已切回自动跟随当前章', undefined, '故事神鱼');
      } else if (act === 'reset-chapters') {
        await saveOracleManualChapters([]);
        closeFxSheet('#fx-ora-chapters-sheet');
        renderTopBar();
        notify('info', '已恢复自动跟随当前章', undefined, '故事神鱼');
      } else if (act === 'delete-msg') {
        const id = p$(this).attr('data-ora-id');
        if (!id || !hostConfirm('确定删除这条神鱼聊天记录吗？')) return;
        await deleteOracleLogById(id);
        renderOracleView();
      } else if (act === 'apply-patch') {
        const id = p$(this).attr('data-ora-id');
        const entry = getOracleLogs().find((x) => x && x.id === id);
        if (!entry?.patch?.ops?.length) return;
        try {
          const res = await applyOracleJsonPatch(entry.patch.ops, '', id);
          if (res.unchanged) {
            notify('info', '当前变量值已经一致，没有产生新改动', undefined, '故事神鱼');
          } else {
            await setOracleLogApplied(id, true);
            notify('success', `已应用 ${res.applied} 项变量修改`, undefined, '故事神鱼');
          }
          renderOracleView();
        } catch (err) {
          notify('error', err?.message || '应用变量修改失败', undefined, '故事神鱼');
        }
      } else if (act === 'undo-patch') {
        const res = await undoLastOraclePatch();
        if (res.ok) await setOracleLogApplied(res.entryId, false);
        notify(res.ok ? 'success' : 'warning', res.ok ? '已撤销上次变量修改' : res.reason, undefined, '故事神鱼');
        renderOracleView();
      } else if (act === 'fill-input' || act === 'copy-sug' || act === 'enable-guard') {
        const id = p$(this).attr('data-ora-id');
        const idx = parseInt(p$(this).attr('data-ora-idx'), 10);
        const entry = getOracleLogs().find((x) => x && x.id === id);
        const sug = entry?.suggestions?.[idx];
        if (!sug?.text) return;
        if (act === 'fill-input') {
          const ok = fillHostChatInput(sug.text);
          notify(ok ? 'success' : 'warning', ok ? '已填入主对话框' : '未找到主聊天输入框', undefined, '故事神鱼');
        } else if (act === 'copy-sug') {
          const ok = await copyTextSafe(sug.text);
          notify(ok ? 'success' : 'warning', ok ? '已复制到剪贴板' : '复制失败', undefined, '故事神鱼');
        } else if (act === 'enable-guard') {
          const stat = readLatestMvuData(-1)?.stat_data || null;
          const curDisplay = String(stat?.剧情?.剧情显示 || stat?.剧情显示 || '').trim();
          await setOracleGuard({ hint: sug.text, chapterDisplay: curDisplay });
          renderTopBar();
          notify('success', '已开启柔和拉回提示（最多持续 3 轮，切章自动关闭）', undefined, '故事神鱼');
        }
      } else if (act === 'clear-guard') {
        await clearOracleGuard();
        renderTopBar();
        notify('info', '已关闭柔和拉回提示', undefined, '故事神鱼');
      }
    })
    .on('keydown', '#fx-ora-input', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const q = String(p$(this).val() || '').trim();
        if (!q) return;
        p$(this).val('');
        submitOracleTask('chat', q);
      }
    });

  bindOracleAutoCheckTipEvents();
  refreshOracleDiscoverDot();
}
