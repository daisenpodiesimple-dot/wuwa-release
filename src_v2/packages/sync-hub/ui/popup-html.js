/**
 * @file popup-html.js
 * @description 更新日志与世界书整本替换确认弹窗 HTML 模板生成（零内联事件、严格 HTML 转义）
 */

import { escHtml as escapeHtml } from '../../../shared/utils/dom.js';

export const MUTE_CHECKBOX_ID = 'wuwa-mute-auto-changelog';

/**
 * 极简安全 Markdown 转 HTML（支持 ## / ### 标题、列表项、加粗与行内代码）
 * @param {string} rawMarkdown
 * @returns {string}
 */
export function renderChangelogMarkdown(rawMarkdown) {
  const text = String(rawMarkdown || '').trim();
  if (!text) {
    return '<div style="color:#9ca3af;font-size:13px;padding:8px 0;">暂无更新日志</div>';
  }

  const formatInline = (s) =>
    escapeHtml(s)
      .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#f9fafb;font-weight:600;">$1</strong>')
      .replace(
        /`([^`]+)`/g,
        '<code style="padding:1px 5px;border-radius:4px;background:rgba(255,255,255,0.08);font-size:12px;">$1</code>'
      );

  const lines = text.split(/\r?\n/);
  const blocks = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      blocks.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith('# ')) {
      // 跳过顶层「# 更新日志」标题，避免与弹窗标题重复
      continue;
    }
    if (line.startsWith('## ')) {
      closeList();
      const title = formatInline(line.slice(3).trim());
      const topMargin = blocks.length > 0 ? '14px' : '2px';
      blocks.push(
        `<div style="margin:${topMargin} 0 6px;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,0.1);font-size:14px;font-weight:700;color:#facc15;">${title}</div>`
      );
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      const sub = formatInline(line.slice(4).trim());
      blocks.push(
        `<div style="margin:8px 0 4px;font-size:13px;font-weight:600;color:#93c5fd;">${sub}</div>`
      );
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        blocks.push('<ul style="margin:4px 0 6px;padding-left:18px;list-style:disc;">');
        inList = true;
      }
      const item = formatInline(line.replace(/^[-*]\s+/, ''));
      blocks.push(`<li style="margin:3px 0;line-height:1.65;color:#e5e7eb;font-size:13px;">${item}</li>`);
      continue;
    }
    closeList();
    blocks.push(`<div style="margin:4px 0;line-height:1.65;color:#e5e7eb;font-size:13px;">${formatInline(line)}</div>`);
  }

  closeList();
  return blocks.join('');
}

/**
 * 构建通用更新日志弹窗（用于脚本/正则热更提示与「关于角色卡 → 更新日志」查看）
 * @param {{
 *   title?: string,
 *   summaryText?: string,
 *   changelog?: string,
 *   showMuteCheckbox?: boolean
 * }} opts
 * @returns {{ html: string, plainText: string }}
 */
export function buildChangelogPopupContent(opts = {}) {
  const title = escapeHtml(opts.title || '更新日志');
  const summaryText = opts.summaryText ? escapeHtml(opts.summaryText) : '';
  const changelogHtml = renderChangelogMarkdown(opts.changelog || '');
  const showMute = Boolean(opts.showMuteCheckbox);

  const summaryBlock = summaryText
    ? `<div style="margin-bottom:10px;padding:8px 11px;border-radius:7px;background:rgba(59,130,246,0.12);border:1px solid rgba(96,165,250,0.3);color:#bfdbfe;font-size:12.5px;line-height:1.5;">${summaryText}</div>`
    : '';

  const muteBlock = showMute
    ? `<label style="display:inline-flex;align-items:center;gap:7px;margin-top:11px;font-size:12.5px;color:#9ca3af;cursor:pointer;user-select:none;">
        <input type="checkbox" id="${MUTE_CHECKBOX_ID}" style="width:14px;height:14px;margin:0;cursor:pointer;accent-color:#60a5fa;">
        <span>以后自动更新时不再弹出（可在「终端 → 我 → 关于角色卡」中重新开启）</span>
      </label>`
    : '';

  const html = `
<div style="text-align:left;font-family:system-ui,-apple-system,sans-serif;color:#f3f4f6;padding:4px 2px;">
  <div style="padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.12);margin-bottom:10px;">
    <div style="font-size:16px;font-weight:700;color:#f9fafb;">${title}</div>
  </div>
  ${summaryBlock}
  <div style="max-height:52vh;overflow-y:auto;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
    ${changelogHtml}
  </div>
  ${muteBlock}
</div>`.trim();

  const plainText = [
    opts.title || '更新日志',
    opts.summaryText || '',
    '',
    String(opts.changelog || '暂无更新日志').trim(),
  ]
    .filter(Boolean)
    .join('\n');

  return { html, plainText };
}

/**
 * 构建世界书更新/重装确认弹窗 HTML 与纯文本兜底文案
 * @param {{
 *   bookName: string,
 *   localVersionLabel: string,
 *   cloudVersionLabel: string,
 *   entryCount: number,
 *   changelog: string,
 *   updatedItems?: string[],
 *   isReinstall?: boolean
 * }} opts
 * @returns {{ html: string, plainText: string }}
 */
export function buildWorldbookSyncPopupContent(opts) {
  const bookName = escapeHtml(opts.bookName || 'WuWa World Info MVU');
  const localVer = escapeHtml(opts.localVersionLabel || '旧版');
  const cloudVer = escapeHtml(opts.cloudVersionLabel || '最新版');
  const count = Number(opts.entryCount) || 0;
  const isReinstall = Boolean(opts.isReinstall);
  const updatedItems = Array.isArray(opts.updatedItems) ? opts.updatedItems.filter(Boolean) : [];

  const changelogHtml = renderChangelogMarkdown(opts.changelog || '');

  const headerTitle = isReinstall
    ? `覆盖修复世界书（${cloudVer}）`
    : `世界书需要更新：${localVer} → ${cloudVer}`;

  const extraUpdatedHtml =
    updatedItems.length > 0
      ? `<div style="margin-bottom:10px;padding:8px 11px;border-radius:7px;background:rgba(59,130,246,0.12);border:1px solid rgba(96,165,250,0.3);color:#bfdbfe;font-size:12.5px;line-height:1.5;">已同步更新：${escapeHtml(updatedItems.join('、'))}</div>`
      : '';

  const html = `
<div style="text-align:left;font-family:system-ui,-apple-system,sans-serif;color:#f3f4f6;padding:4px 2px;">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid rgba(212,175,55,0.3);margin-bottom:10px;">
    <div style="font-size:16px;font-weight:700;color:#facc15;">${headerTitle}</div>
  </div>
  ${extraUpdatedHtml}
  <div style="margin-bottom:12px;max-height:42vh;overflow-y:auto;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
    ${changelogHtml}
  </div>
  <div style="padding:11px 13px;border-radius:8px;background:rgba(220,38,38,0.14);border:1px solid rgba(248,113,113,0.45);color:#fecaca;font-size:13px;line-height:1.65;">
    <div style="font-weight:700;color:#f87171;margin-bottom:4px;">整本替换提醒</div>
    <div>点击确认将<strong>清空并整本替换</strong>当前主世界书 <code>${bookName}</code>。</div>
    <div style="margin-top:4px;">如果你自行修改过官方词条或新建了个人设定条目，请先点击取消并备份世界书，再进行更新。</div>
  </div>
</div>`.trim();

  const plainText = [
    isReinstall ? `重新覆盖修复世界书（${opts.cloudVersionLabel || '最新版'}）` : `世界书需要更新：${opts.localVersionLabel || '旧版'} -> ${opts.cloudVersionLabel || '最新版'}`,
    `目标世界书：${opts.bookName || 'WuWa World Info MVU'}（共 ${count} 条）`,
    updatedItems.length > 0 ? `已同步更新：${updatedItems.join('、')}` : '',
    '',
    String(opts.changelog || '暂无更新日志').trim(),
    '',
    '提醒：确认将整本覆盖替换当前世界书；如有自行修改或新建的条目，请先取消并备份后再更新。',
  ]
    .filter(Boolean)
    .join('\n');

  return { html, plainText };
}
