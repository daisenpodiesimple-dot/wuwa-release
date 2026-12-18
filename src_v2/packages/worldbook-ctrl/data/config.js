/**
 * @file config.js
 * @description 世界书控制静态配置、配色表、分类映射与文案常量
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import {
  publishGlobalContract,
  unpublishGlobalContract,
} from '../../../shared/bridge/host.js';

export const SWITCHER_CONFIG = {
  buttonName: '📚 世界书控制',
  storageKey: 'wuwa_wb_v4_0_settings',
  colors: {
    pro: '#30d158',
    lite: '#0a84ff',
    manualBlue: '#0a84ff',
    autoBlue: '#3b82f6',
    tempBlue: '#6366f1',
    green: '#30d158',
    storyOn: '#ff9f0a',
    storyActive: '#ffd60a',
    summaryOn: '#bf5af2',
    summaryActive: '#da8fff',
    inactive: '#636366',
    bg: '#16181e',
    border: 'rgba(255,255,255,0.16)',
    tabActive: '#0a84ff',
    tabInactive: 'transparent',
    virgin: '#ff6482',
    nonVirgin: '#bf5af2',
  },
};

/**
 * 向全局及父窗口暴露 SWITCHER_CONFIG（契约已登记于 registry.js：供开场白环境自检与 R2 verifyToken 使用）
 */
export function publishSwitcherConfig() {
  publishGlobalContract(ALLOWED_GLOBAL_KEYS.SWITCHER_CONFIG, SWITCHER_CONFIG);
}

/**
 * 卸载全局 SWITCHER_CONFIG 契约
 */
export function unpublishSwitcherConfig() {
  unpublishGlobalContract(ALLOWED_GLOBAL_KEYS.SWITCHER_CONFIG, SWITCHER_CONFIG);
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
export const TUTORIAL_KEY_ALIASES = [TUTORIAL_KEY, 'wuwa_wb_v4_tutorial_seen'];

export const TUTORIAL_TEXT =
  '世界书控制使用说明\n\n' +
  'Pro 词条：\n' +
  '细节更丰富，角色描写更完整，占用 Token 较多，适合当前剧情中的主要角色。\n\n' +
  'Lite 词条：\n' +
  '保留基础人设，占用 Token 较少，适合短暂登场或仅被提及的次要角色。\n\n' +
  '自动模式：\n' +
  '自动为在场角色与开场互动角色开启 Pro，默认上限 3 个，超出名额会自动切回 Lite；可在“上限”按钮中调整。\n\n' +
  '永久 Pro（星标按钮）：\n' +
  '点击星标后该角色始终保持 Pro，不占名额，也不会被自动关闭。\n\n' +
  '手动切换：\n' +
  '点击 Pro / Lite 可手动切换状态；已达上限时需先释放名额或调高上限。';

export const DETAIL_TEXT =
  '\n\n—— 优先级说明 ——\n\n' +
  '1. 开场指令扫描（最高优先）\n' +
  '检测到输入框包含开场生成指令时，读取互动角色强制开启 Pro，并清空手动 Pro 队列。\n\n' +
  '2. 环境在场扫描（常规优先）\n' +
  '读取变量中的在场状态，采用惰性淘汰队列：\n' +
  '• 角色离场时粘性保留 Pro\n' +
  '• 超出上限时优先淘汰不在场角色\n' +
  '• 仍超出时按好感度从低到高淘汰在场自动 Pro 角色\n\n' +
  '手动 Pro：优先于自动分配，占用名额。\n' +
  '永久 Pro：不占名额，永不自动关闭。';

export function buildSimpTradConfirmText(newMode) {
  return (
    '赛博朋克官方简中与繁中译名差异较大。\n\n' +
    '简体模式：使用官方简体中文译名\n' +
    '繁体模式：使用官方繁體中文譯名，并启用术语纠正提示词\n\n' +
    `确定要切换至${newMode === 'simp' ? '简体模式' : '繁体模式'}吗？`
  );
}

/**
 * 悬浮窗深浅色 Liquid Glass 主题色板
 * @param {boolean} uiDarkMode
 */
export function getFloatColors(uiDarkMode) {
  return uiDarkMode
    ? {
        bg: 'rgba(20,24,34,0.78)',
        border: 'rgba(255,255,255,0.18)',
        text: '#f8fafc',
        headBg: 'rgba(255,255,255,0.04)',
        headText: '#f8fafc',
        headBorder: 'rgba(255,255,255,0.10)',
        secTitle: 'rgba(235,235,245,0.58)',
        secBorder: 'rgba(255,255,255,0.10)',
        itemProBg: 'rgba(48,209,88,0.15)',
        itemProText: '#f8fafc',
        itemBg: 'rgba(255,255,255,0.07)',
        itemText: '#e2e8f0',
        more: 'rgba(235,235,245,0.52)',
        toggle: '#0a84ff',
        empty: 'rgba(235,235,245,0.44)',
      }
    : {
        bg: 'rgba(248,250,252,0.84)',
        border: 'rgba(15,23,42,0.12)',
        text: '#0f172a',
        headBg: 'rgba(15,23,42,0.03)',
        headText: '#0f172a',
        headBorder: 'rgba(15,23,42,0.08)',
        secTitle: 'rgba(15,23,42,0.52)',
        secBorder: 'rgba(15,23,42,0.09)',
        itemProBg: 'rgba(52,199,89,0.14)',
        itemProText: '#0f172a',
        itemBg: 'rgba(15,23,42,0.05)',
        itemText: '#1e293b',
        more: 'rgba(15,23,42,0.48)',
        toggle: '#007aff',
        empty: 'rgba(15,23,42,0.42)',
      };
}
