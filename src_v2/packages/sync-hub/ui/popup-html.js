/**
 * @file popup-html.js
 * @description 世界书整本替换确认弹窗纯 HTML 模板生成（零内联事件、严格 HTML 转义）
 */

import { escHtml as escapeHtml } from '../../../shared/utils/dom.js';

/**
 * 构建世界书更新/重装确认弹窗 HTML 与纯文本兜底文案
 * @param {{
 *   bookName: string,
 *   localVersionLabel: string,
 *   cloudVersionLabel: string,
 *   entryCount: number,
 *   changelog: string,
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

  const rawLines = String(opts.changelog || '常规词条维护与剧情同步更新')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const changelogHtml = rawLines
    .map(
      (line) =>
        `<div style="margin:4px 0;line-height:1.6;color:#e5e7eb;font-size:13px;">${escapeHtml(line)}</div>`
    )
    .join('');

  const headerTitle = isReinstall
    ? `覆盖修复世界书（${cloudVer}）`
    : `发现世界书更新：${localVer} → ${cloudVer}`;

  const html = `
<div style="text-align:left;font-family:system-ui,-apple-system,sans-serif;color:#f3f4f6;padding:4px 2px;">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid rgba(212,175,55,0.3);margin-bottom:12px;">
    <div style="font-size:16px;font-weight:700;color:#facc15;">${headerTitle}</div>
  </div>

  <div style="margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
    <div style="font-size:12px;font-weight:600;color:#9ca3af;margin-bottom:6px;letter-spacing:0.04em;">📋 本次世界书更新公告</div>
    ${changelogHtml}
  </div>

  <div style="padding:11px 13px;border-radius:8px;background:rgba(220,38,38,0.14);border:1px solid rgba(248,113,113,0.45);color:#fecaca;font-size:13px;line-height:1.65;">
    <div style="font-weight:700;color:#f87171;margin-bottom:4px;">⚠️ 整本替换警告（请务必阅读）</div>
    <div>点击确认将<strong>直接清空并整本替换</strong>当前绑定的主世界书 <code>${bookName}</code>（章节列表将自动随之同步）。</div>
    <div style="margin-top:4px;">如果你曾在世界书中<strong>自行修改过官方词条</strong>或<strong>新建了个人 OC / 设定条目</strong>，请先点击取消，前往酒馆世界书面板导出备份后再执行替换！</div>
  </div>
</div>`.trim();

  const plainText = [
    `【${isReinstall ? '重新覆盖修复世界书' : `发现新版世界书 ${localVer} -> ${cloudVer}`}】`,
    `目标世界书：${opts.bookName || 'WuWa World Info MVU'}（共 ${count} 条）`,
    '',
    '更新内容：',
    ...rawLines,
    '',
    '⚠️ 重要警告：确认更新将直接整本覆盖替换当前世界书！若你有自行修改或新建的条目，请先取消并备份后再更新。是否立即替换？',
  ].join('\n');

  return { html, plainText };
}
