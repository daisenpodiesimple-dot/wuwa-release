/**
 * @file character-appearance.js
 * @description 状态栏与漂泊行迹共用的官方角色形态。切换点沿用飞讯的剧情权重。
 */
const STAGES = [
  { name: '秧秧', after: 3502, avatars: ['Avatars/yangyang.webp', 'Avatars/yangyang_new.webp'] },
];

export function readAppearanceWeight(stat) {
  const weight = Number(stat?.剧情?.剧情权重 ?? stat?.剧情权重);
  return Number.isFinite(weight) ? weight : 0;
}

export function findAppearance(name) {
  return STAGES.find((entry) => String(name || '').includes(entry.name));
}

export function storyPortraitStage(name, weight) {
  const entry = findAppearance(name);
  return entry ? Number(weight > entry.after) : null;
}
