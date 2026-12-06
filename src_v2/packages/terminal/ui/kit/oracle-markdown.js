/**
 * @file kit/oracle-markdown.js
 * @description 故事神鱼轻量安全 Markdown 渲染器（先 escHtml 防注入，再解析常用排版）
 */

import { escHtml } from '../../../../shared/utils/dom.js';

function renderInline(escaped) {
  let s = escaped;
  s = s.replace(/`([^`\n]+)`/g, '<code class="fx-ora-md-code">$1</code>');
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+?)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

export function renderOracleMarkdown(rawText) {
  const src = String(rawText || '').replace(/\r\n?/g, '\n');
  if (!src.trim()) return '';

  const codeBlocks = [];
  const placeholderText = src.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, body) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="fx-ora-md-pre"><code>${escHtml(body.replace(/\n$/, ''))}</code></pre>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  const lines = placeholderText.split('\n');
  const out = [];
  let listType = '';

  const closeList = () => {
    if (listType) {
      out.push(listType === 'ol' ? '</ol>' : '</ul>');
      listType = '';
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const cbMatch = trimmed.match(/^\u0000CODEBLOCK_(\d+)\u0000$/);
    if (cbMatch) {
      closeList();
      out.push(codeBlocks[Number(cbMatch[1])] || '');
      continue;
    }
    if (!trimmed) {
      closeList();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      out.push('<hr class="fx-ora-md-hr">');
      continue;
    }
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const lvl = Math.min(4, hMatch[1].length);
      out.push(`<div class="fx-ora-md-h fx-ora-md-h${lvl}">${renderInline(escHtml(hMatch[2]))}</div>`);
      continue;
    }
    const bqMatch = trimmed.match(/^>\s?(.*)$/);
    if (bqMatch) {
      closeList();
      out.push(`<blockquote class="fx-ora-md-quote">${renderInline(escHtml(bqMatch[1]))}</blockquote>`);
      continue;
    }
    const ulMatch = rawLine.match(/^\s*[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        out.push('<ul class="fx-ora-md-list">');
      }
      out.push(`<li>${renderInline(escHtml(ulMatch[1]))}</li>`);
      continue;
    }
    const olMatch = rawLine.match(/^\s*(\d+)[.)]\s+(.+)$/);
    if (olMatch) {
      const itemNum = parseInt(olMatch[1], 10);
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        const startAttr = Number.isFinite(itemNum) && itemNum !== 1 ? ` start="${itemNum}"` : '';
        out.push(`<ol class="fx-ora-md-list is-ol"${startAttr}>`);
      }
      const valAttr = Number.isFinite(itemNum) ? ` value="${itemNum}"` : '';
      out.push(`<li${valAttr}>${renderInline(escHtml(olMatch[2]))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="fx-ora-md-p">${renderInline(escHtml(trimmed))}</p>`);
  }
  closeList();
  return out.join('');
}
