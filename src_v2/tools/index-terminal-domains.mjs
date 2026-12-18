/**
 * @file index-terminal-domains.mjs
 * @description terminal 超大包 10 子域显式分类器与元数据定义
 */

export const TERMINAL_DOMAINS = Object.freeze([
  {
    id: 'feixun-chat',
    title: '飞讯聊天与联系人',
    desc: '私聊/群聊消息收发、联系人解锁、表情包、主动消息、外观与角色标签',
  },
  {
    id: 'radio',
    title: '先约电台',
    desc: '电台曲库、音频播放引擎、自动 BGM、歌词同步、灵动岛与播放页',
  },
  {
    id: 'forum',
    title: '索拉论坛',
    desc: '论坛帖子引擎、列表/详情/发帖/猜测弹窗与论坛设置',
  },
  {
    id: 'moments',
    title: '好友动态',
    desc: '朋友圈动态生成、媒体附件、评论互动与设置页',
  },
  {
    id: 'bounty-oracle',
    title: '地区委托与故事神谕',
    desc: '地区悬赏委托引擎与故事神谕支线推演/世界书安全写入',
  },
  {
    id: 'cg-gallery',
    title: 'CG 图鉴与楼层图卡',
    desc: 'CG 解锁记录、图库预缓存、楼层图卡交互与全屏看图',
  },
  {
    id: 'wallet-mainline',
    title: '贝币钱包与正文联动',
    desc: '贝币账本、转账、红包引擎、支付页与正文飞讯联动调度',
  },
  {
    id: 'me-settings',
    title: '我与全局设置',
    desc: '「我」标签页、全局设置弹窗、图标管理、聊天总结与存储配置',
  },
  {
    id: 'shell-kit-infra',
    title: '外壳、UI Kit 与底层服务',
    desc: '入口装配、Services、AI/任务队列、UI Kit、Shell 路由与 uiHooks 映射',
  },
  {
    id: 'styles-map',
    title: '样式表总览',
    desc: '全量 27 份 CSS 样式表的密度警告、区块行号与类前缀速查',
  },
]);

const FEIXUN_CHAT_PREFIXES = [
  'availability-store',
  'chat-',
  'contact-',
  'emoji-',
  'feixun-',
  'generation-stop',
  'group-',
  'mvu-role-resolver',
  'rover-contact-',
  'physical-',
  'poke-runner',
  'proactive-',
  'relation-sync',
  'send-',
  'char-regions',
  'add-char-ui',
  'char-tags-modal',
  'composer-',
];

const ME_SETTINGS_FILES = new Set([
  'ui/me-tab-ui.js',
  'ui/me-profile-dossier.js',
  'ui/settings-modals-ui.js',
  'ui/templates/settings-general.html',
  'ui/templates/settings-views.html',
  'ui/templates/quick-settings.html',
  'core/storage-config.js',
  'core/font-loader.js',
  'core/font-web-loader.js',
  'data/terminal-fonts.js',
  'ui/font-settings-ui.js',
  'ui/quick-settings.js',
  'ui/terminal-icon-settings-ui.js',
  'data/terminal-icons.js',
  'ui/api-preset-settings-ui.js',
  'ui/api-summary-modals-ui.js',
  'ui/summary-modal-ui.js',
  'core/summary-engine.js',
]);

const INFRA_EXACT_FILES = new Set([
  'index.js',
  'core/state.js',
  'core/host-env.js',
  'core/image-cache.js',
  'core/image-cache-helpers.js',
  'core/prompt-shield.js',
  'core/worldbook-sync.js',
  'core/feed-time-pager.js',
  'core/ai-generate.js',
  'core/preset-dispatch.js',
  'core/tool-call-turing-codec.js',
  'data/ai-prompts-data.js',
  'data/konata-prompts-data.js',
  'ui/styles-bundle.js',
  'ui/shell-drag-ball.js',
  'ui/shell-layout.js',
  'ui/shell-statusbar.js',
  'ui/ball-notify-bubble.js',
  'ui/drag-tabs-helper.js',
  'ui/tab-swipe.js',
  'ui/templates/index.js',
  'ui/templates/panel.html',
  'ui/templates/modals.html',
]);

/**
 * 将 packages/terminal 下的相对路径精确归入 10 个子域之一
 * 未命中任何显式规则时返回 'unclassified'，供 --check 阻断告警
 * @param {string} relPath
 * @returns {string}
 */
export function classifyTerminalFile(relPath) {
  const rel = relPath.replace(/\\/g, '/');

  if (rel.startsWith('ui/styles/') && rel.endsWith('.css')) return 'styles-map';
  if (/^(?:core|data|ui)\/radio-/.test(rel) || rel.startsWith('ui/templates/radio-')) return 'radio';
  if (/^(?:core|data|ui)\/forum-/.test(rel) || rel === 'ui/templates/forum-view.html') return 'forum';
  if (/^(?:core|data|ui)\/moments-/.test(rel) || rel === 'ui/templates/moments-view.html' || rel === 'ui/pc-moments-desktop.js') return 'moments';
  if (/^(?:core|data|ui)\/(?:bounty|oracle)-/.test(rel) || rel === 'ui/templates/bounty-view.html' || rel === 'ui/templates/oracle.html') {
    return 'bounty-oracle';
  }
  if (/^(?:core|data|ui)\/cg-/.test(rel)) return 'cg-gallery';
  if (/^(?:core|ui)\/(?:economy-wallet|wallet-|payment-|transfer-|redpacket-|mainline-)/.test(rel) || rel === 'core/time-quote.js') {
    return 'wallet-mainline';
  }
  if (ME_SETTINGS_FILES.has(rel)) return 'me-settings';

  const base = rel.replace(/^(?:core|data|ui)\//, '');
  if (FEIXUN_CHAT_PREFIXES.some((p) => base.startsWith(p))) return 'feixun-chat';

  if (
    INFRA_EXACT_FILES.has(rel) ||
    rel.startsWith('core/prompt-shield') ||
    rel.startsWith('core/tool-call') ||
    rel.startsWith('data/prompt-shield') ||
    rel.startsWith('core/task-') ||
    rel.startsWith('core/services/') ||
    rel.startsWith('ui/shell/') ||
    rel.startsWith('ui/kit/')
  ) {
    return 'shell-kit-infra';
  }

  return 'unclassified';
}

function lineAt(text, idx) {
  let line = 1;
  for (let i = 0; i < idx; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function extractTopLevelKeysFromObjectLiteral(cleaned, openBraceIdx) {
  const keys = [];
  let depth = 0;
  let i = openBraceIdx;
  const n = cleaned.length;
  let expectingKey = true;
  while (i < n) {
    const ch = cleaned[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < n && cleaned[i] !== q) {
        if (cleaned[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{' || ch === '(' || ch === '[') {
      depth++;
      expectingKey = depth === 1 && ch === '{';
      i++;
      continue;
    }
    if (ch === '}' || ch === ')' || ch === ']') {
      depth--;
      if (depth <= 0) break;
      expectingKey = false;
      i++;
      continue;
    }
    if (depth === 1) {
      if (ch === ',') { expectingKey = true; i++; continue; }
      if (expectingKey && /[A-Za-z_$]/.test(ch)) {
        const start = i;
        while (i < n && /[\w$]/.test(cleaned[i])) i++;
        const ident = cleaned.slice(start, i);
        let j = i;
        while (j < n && /\s/.test(cleaned[j])) j++;
        if (cleaned[j] === ':' || cleaned[j] === ',' || cleaned[j] === '}' || cleaned[j] === '(') {
          keys.push({ name: ident, line: lineAt(cleaned, start) });
          expectingKey = false;
        }
        continue;
      }
    }
    i++;
  }
  return keys;
}

/**
 * 提取 terminal 模块中的 uiHooks 注册点与调用点
 * @param {string} cleaned
 * @param {string} relInPkg
 */
export function extractTerminalUiHooks(cleaned, relInPkg) {
  const defs = [];
  const regs = [];
  const calls = [];
  if (relInPkg === 'core/state.js') {
    const m = /export\s+const\s+uiHooks\s*=\s*\{/.exec(cleaned);
    if (m) defs.push(...extractTopLevelKeysFromObjectLiteral(cleaned, m.index + m[0].length - 1));
  }
  const regRe = /registerTerminalUiHooks\s*\(\s*\{/g;
  let rm;
  while ((rm = regRe.exec(cleaned)) !== null) {
    regs.push(...extractTopLevelKeysFromObjectLiteral(cleaned, rm.index + rm[0].length - 1));
  }
  const assignRe = /\buiHooks\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
  let am;
  while ((am = assignRe.exec(cleaned)) !== null) regs.push({ name: am[1], line: lineAt(cleaned, am.index) });
  const callRe = /\buiHooks\.([A-Za-z_$][\w$]*)(?!\s*=(?!=))/g;
  let cm;
  while ((cm = callRe.exec(cleaned)) !== null) calls.push({ name: cm[1], line: lineAt(cleaned, cm.index) });
  return { defs, regs, calls };
}
