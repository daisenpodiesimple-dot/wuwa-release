/**
 * @file config.js
 * @description 世界书控制静态配置、配色表、分类映射与文案常量
 */

import { getHostWindow } from '../../../shared/bridge/host.js';

export const SWITCHER_CONFIG = {
  buttonName: '📚 世界书控制',
  storageKey: 'wuwa_wb_v4_0_settings',
  scanDepth: 5,
  colors: {
    pro: '#48bb78',
    lite: '#4299e1',
    storyOn: '#ed8936',
    storyActive: '#ecc94b',
    summaryOn: '#9f7aea',
    summaryActive: '#d6bcfa',
    inactive: '#4a5568',
    bg: '#1a202c',
    border: '#2d3748',
    tabActive: '#2b6cb0',
    tabInactive: 'transparent',
    floatBg: 'rgba(0, 0, 0, 0.55)',
    virgin: '#f687b3',
    nonVirgin: '#9f7aea',
  },
};

/**
 * 向全局及父窗口暴露 SWITCHER_CONFIG（契约已登记于 registry.js：供开场白环境自检与 R2 verifyToken 使用）
 */
export function publishSwitcherConfig() {
  globalThis.SWITCHER_CONFIG = SWITCHER_CONFIG;
  if (typeof window !== 'undefined') {
    window.SWITCHER_CONFIG = SWITCHER_CONFIG;
  }
  const hostWin = getHostWindow();
  if (hostWin) {
    try {
      hostWin.SWITCHER_CONFIG = SWITCHER_CONFIG;
    } catch {
      // ignore cross-origin
    }
  }
  if (typeof window !== 'undefined' && window.top) {
    try {
      window.top.SWITCHER_CONFIG = SWITCHER_CONFIG;
    } catch {
      // ignore cross-origin
    }
  }
}

export const OTHER_ENTRIES_CONFIG = {
  L1_CATEGORIES: {
    '📚': '📚 设定',
    '🗺️': '🗺️ 地区',
    '👥': '👥 组织',
    '📍': '📍 地点',
    '👤': '👤 NPC',
    '👹': '👹 残象',
    '🐱': '🐱 伙伴',
    '🍔': '🍔 食物',
    '📅': '📅 历史',
  },
  MISC: {
    '🐟': '鱼类图鉴',
    '🛍️': '物品',
    '🎵': '音乐',
    '📐': '日程',
  },
  REGION_MAP: {
    '🏛️': '黎那汐塔/拉古那',
    '🏫': '拉海洛',
    '🐉': '瑝珑/今州',
    '🦊': '梦州/玄方',
    '🌊': '黑海岸',
    '⚔️': '七丘',
    '🗽': '新联邦',
    '🌸': '苇原',
    '❄️': '罗伊冰原',
    '🌙': '边缘行者',
    '🌍': '通用世界观',
    '🧛‍♂️': '残星会',
    '🎮': '游戏',
    '🎇': '无尽宴会',
    '👹': '残象',
  },
  REGION_ORDER: [
    '🌍 通用世界观',
    '🐉 瑝珑/今州',
    '🌊 黑海岸',
    '🏛️ 黎那汐塔/拉古那',
    '⚔️ 七丘',
    '🏫 拉海洛',
    '❄️ 罗伊冰原',
    '🦊 梦州/玄方',
  ],
  L1_ORDER: [
    '♀️ 女性角色',
    '♂️ 男性角色',
    '🗺️ 地区',
    '📍 地点',
    '📚 设定',
    '👥 组织',
    '👤 NPC',
    '👹 残象',
    '🐱 伙伴',
    '🍔 食物',
    '📅 历史',
    '✨ 杂项',
    '❓ 未分类',
  ],
  EXCLUDE_CP: {
    0x2640: '角色',
    0x2642: '角色',
    0x270d: '剧情',
    0x1f3ac: '梗概',
    0x1f3f7: '标记',
  },
};

export const TUTORIAL_KEY = 'wuwa_wb_v4_0_tutorial_seen';

export const TUTORIAL_TEXT =
  '🌊 欢迎使用 WuWa 世界书控制！\n\n' +
  '📖 Pro 是什么？\n' +
  '→ 细节更多的世界书词条，角色描写更丰富，但占用 Token 更多。\n' +
  '→ 适合常驻在剧情中的主要角色。\n\n' +
  '📄 Lite 是什么？\n' +
  '→ 细节更少的精简词条，只保留基本人设，占用 Token 较少。\n' +
  '→ 适合短暂登场、只被提及的次要角色。\n\n' +
  '🤖 自动模式做什么？\n' +
  '→ 自动把「在场的角色」「开场互动角色」开启 Pro。\n' +
  '→ 同时只能有 3 个 Pro（默认），超出名额的角色会自动切回 Lite。\n' +
  '→ 点击 ⚙️ 设置图标可以修改上限。\n\n' +
  '⭐ 永久 Pro（五角星按钮）\n' +
  '→ 点击 ⭐ 后该角色永远保持 Pro，不占用名额，永远不会被自动关闭。\n\n' +
  '🔧 手动操作\n' +
  '→ 点击 Pro / Lite 按钮可以手动切换角色状态。\n' +
  '→ 已达上限时无法手动开 Pro，需要先把别的角色切回 Lite。';

export const DETAIL_TEXT =
  '\n\n━━━━ 📡 详细优先级说明 ━━━━\n\n' +
  '🥇 开场指令扫描（最高优先）\n' +
  '检测输入框含 [系统指令：生成开场剧情] 时，读取"互动角色"强制开启 Pro。\n' +
  '触发开场指令时会清空手动Pro队列。\n\n' +
  '🥈 环境在场扫描（普通优先）\n' +
  '读取变量中的"是否在场"状态，采用惰性淘汰队列：\n' +
  '• 角色离场时保持 Pro 不关（粘性保留）\n' +
  '• 在场人数超过上限时，优先淘汰不在场的角色\n' +
  '• 仍不够时按好感度从低到高淘汰在场的自动 Pro 角色\n\n' +
  '🔒 手动 Pro：点击 Pro 按钮强制开启，优先于自动分配，占用名额\n' +
  '⭐ 永久 Pro：点击 ⭐ 按钮强制永久开启，不占名额，永不关闭\n' +
  '⚠️ 已达上限时禁止手动切换 Pro，请先释放名额或修改上限';

export function buildSimpTradConfirmText(newMode) {
  return (
    '⚠️ Cyberpunk 2077 官方简中/繁中翻译差异较大\n\n' +
    '简体模式：使用赛博朋克官方简体中文译名\n\n' +
    '繁体模式：使用電馭叛客官方繁體中文譯名\n\n' +
    '繁体模式下会同时启用游戏术语纠正提示词。\n\n' +
    `确定要切换至 ${newMode === 'simp' ? '简体模式' : '繁体模式'} 吗？`
  );
}

/**
 * 悬浮窗深浅色主题色板
 * @param {boolean} uiDarkMode
 */
export function getFloatColors(uiDarkMode) {
  return uiDarkMode
    ? {
        bg: 'rgba(15,20,30,0.92)',
        border: 'rgba(56,189,248,0.35)',
        text: '#e2e8f0',
        headBg: 'rgba(15,20,30,0.96)',
        headText: '#e2e8f0',
        headBorder: 'rgba(255,255,255,0.08)',
        secTitle: '#94a3b8',
        secBorder: 'rgba(56,189,248,0.3)',
        itemProBg: 'rgba(255,255,255,0.08)',
        itemProText: '#e2e8f0',
        itemBg: 'rgba(255,255,255,0.06)',
        itemText: '#cbd5e1',
        more: '#94a3b8',
        toggle: '#38bdf8',
        empty: '#64748b',
      }
    : {
        bg: 'rgba(245,247,250,0.94)',
        border: 'rgba(56,189,248,0.5)',
        text: '#1e293b',
        headBg: 'rgba(245,247,250,0.97)',
        headText: '#1e293b',
        headBorder: 'rgba(15,23,42,0.12)',
        secTitle: '#475569',
        secBorder: 'rgba(2,132,199,0.5)',
        itemProBg: 'rgba(15,23,42,0.08)',
        itemProText: '#1e293b',
        itemBg: 'rgba(15,23,42,0.06)',
        itemText: '#334155',
        more: '#64748b',
        toggle: '#0284c7',
        empty: '#94a3b8',
      };
}
