/**
 * @file options-parser.js
 * @description 行动界面楼层原文读取与 <selection> 选项标签解析
 */

import { state } from './state-settings.js';

/**
 * 转义字符串为正则字面量安全形式（使用动态拼接避开 String.replace 的 $& 特殊替换符）
 * @param {string} s
 * @returns {string}
 */
export function escapeRegex(s) {
  const replacement = [92, 36, 38].map((c) => String.fromCharCode(c)).join('');
  return s.replace(/[.*+?^${}()|[\]\\]/g, replacement);
}

/**
 * 读取「行动界面」选项来源楼层的原文：
 * 优先用 getMessageId(window.name) 取当前 iframe 所处楼层；
 * 取不到时回退到最新的、角色为 assistant 的楼层。
 * @returns {string}
 */
export function getOptionsSourceText() {
  try {
    if (typeof getMessageId === 'function' && window.name) {
      try {
        const id = getMessageId(window.name);
        if (typeof id === 'number' && !isNaN(id) && id >= 0) {
          const arr = typeof getChatMessages === 'function' ? getChatMessages(id) : null;
          if (arr && arr.length && arr[0].message) return arr[0].message;
        }
      } catch {
        // fallthrough
      }
    }
    if (typeof getChatMessages === 'function') {
      const arr = getChatMessages(-1, { role: 'assistant' });
      if (arr && arr.length && arr[0].message) return arr[0].message;
    }
  } catch {
    // fallthrough
  }
  return '';
}

/**
 * 提取楼层原文中最后一个选项标签块内的按行选项
 * @param {string} [fallbackText]
 * @returns {Array<{ html: string, text: string, fast?: boolean }>}
 */
export function parseOptions(fallbackText) {
  try {
    let source = getOptionsSourceText();
    if (!source) source = fallbackText || '';

    const open = state.optTagOpen || '<selection>';
    const close = state.optTagClose || '</selection>';
    const openEsc = escapeRegex(open);
    const closeEsc = escapeRegex(close);
    // 捕获组内禁止再次出现开标签本身，防止思维链中孤立开标签吞噬正文
    const pairRe = new RegExp(openEsc + '((?:(?!' + openEsc + ')[\\s\\S])*?)' + closeEsc, 'gi');

    let lastContent = '';
    let m;
    while ((m = pairRe.exec(source)) !== null) {
      if (m[1] && m[1].trim()) lastContent = m[1];
    }
    if (!lastContent) return [];

    const lines = lastContent.split(/\r?\n/);
    return lines
      .map((l) => l && l.trim())
      .filter((l) => !!l)
      .map((line) => {
        try {
          const tmp = document.createElement('div');
          tmp.innerHTML = line;
          const clean = (tmp.textContent || '')
            .replace(/[\u{1F600}-\u{1F64F}]/gu, '')
            .trim();
          return { html: line, text: clean };
        } catch {
          return null;
        }
      })
      .filter((item) => item !== null && (item.text || item.html));
  } catch {
    return [];
  }
}

/**
 * 清理填入输入框的选项文本（去除空白与表情符号）
 * @param {string} text
 * @returns {string}
 */
export function cleanInputText(text) {
  if (!text) return '';
  const emojiRegex =
    /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2300}-\u{23FF}]/gu;
  return text.replace(/\s+/g, '').replace(emojiRegex, '');
}
