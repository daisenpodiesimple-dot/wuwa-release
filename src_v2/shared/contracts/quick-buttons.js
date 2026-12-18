/** 本卡快捷入口只保存显示偏好，不保存动作或脚本。 */
import { resolveTavernFn } from '../bridge/tavern-api.js';
import { readStorageJson } from '../bridge/host.js';

export const QUICK_KEY = 'wuwa.quickButtons.v1';
export const QUICK_ITEMS = [
  { id: 'terminal', title: '终端', icon: '📱' },
  { id: 'plot', title: '剧情控制台', icon: '🎬' },
  { id: 'book', title: '世界书控制', icon: '📚' },
  { id: 'sync', title: '检查云端更新', icon: '🔄' },
];

export function isQuickEmoji(value) {
  if (typeof value !== 'string' || !value || value.length > 48) return false;
  // 单个图形、肤色、国旗、键帽和以 ZWJ 连接的组合表情。
  return /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*|🏴[\u{E0020}-\u{E007E}]+\u{E007F})$/u.test(value);
}

export function quickPrefs(raw) {
  const prefs = { ball: raw?.ball !== false };
  for (const { id, icon } of QUICK_ITEMS) {
    const item = raw?.[id];
    prefs[id] = {
      on: typeof item?.on === 'boolean' ? item.on : id === 'plot' || id === 'book',
      icon: item?.icon === '' || isQuickEmoji(item?.icon) ? item.icon : icon,
    };
  }
  if (!prefs.terminal.on) prefs.ball = true;
  return prefs;
}

export function readQuickPrefs() {
  return quickPrefs(readStorageJson(QUICK_KEY, null));
}

export function quickNames(prefs) {
  return QUICK_ITEMS.filter(({ id }) => prefs[id].on).map(({ id, title }) => ({
    id, name: [prefs[id].icon, title].filter(Boolean).join(' '),
  }));
}

export function isManagedName(name) {
  return typeof name === 'string' && QUICK_ITEMS.some(({ title }) =>
    name === title || (name.endsWith(' ' + title) && isQuickEmoji(name.slice(0, -title.length - 1))));
}

/** 旧卡只移除原脚本自带的入口，保留其他按钮。 */
export async function removeLegacyQuickButton(store, name) {
  const read = resolveTavernFn('getScriptButtons');
  const replace = resolveTavernFn('replaceScriptButtons');
  if (!read || !replace) return;
  try {
    const buttons = await read();
    if (!store._disposed && Array.isArray(buttons) && buttons.some(b => b.name === name)) {
      await replace(buttons.filter(b => b.name !== name));
    }
  } catch (err) { console.warn('[WuWa] 旧快捷入口清理失败', err); }
}
