/**
 * @file app-icons.js
 * @description 手机应用桌面、图标选项和壁纸预览共用的图案。只替换图形，保留按钮和未读角标。
 */
import { loadReliableBgUrl } from '../../../../shared/utils/cdn-image.js';
import { APP_ICON_PACKS } from './app-icon-packs.js';
import { wuwa } from './app-wuwa.js';
import { appLayout, DEFAULT_LAYOUT, GRID_SIZE } from './app-layout.js';

const classic = {
  moments: '<circle cx="16" cy="16" r="5"/><path d="M16 10C6-4 0 15 10 16 0 27 16 32 16 22c10 14 16-5 6-6 10-11-6-16-6-6Z"/>',
  forum: '<circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="5.5" ry="12"/><path d="M4 16h24M7 8q9 6 18 0M7 24q9-6 18 0"/>',
  radio: '<path d="M4 14v5m5-10v14m5-19v24m5-17v11m5-14v16m5-10v4" stroke-width="3"/>',
  bounty: '<circle cx="16" cy="16" r="12"/><path d="m22 9-4 9-9 5 5-10Z" fill="currentColor"/>',
  oracle: '<path d="M28 16q-7-13-19-3l-6-3 2 6-2 6 6-3q12 10 19-3ZM18 9q-5 7 0 14"/><circle cx="22" cy="15" r=".8"/><path d="M23 3v5m-2-2.5h4"/>',
  wallet: '<rect x="4" y="9" width="24" height="18" rx="4"/><path d="M4 14V9q0-2 3-3l13-3q3-.5 3 3v3m5 5h-6a4 4 0 0 0 0 8h6"/><circle cx="22" cy="18" r=".8"/>',
  feixun: '<path d="M3 14 29 4l-7 24-8-7-5 4 1-8L29 4 14 21Z" fill="currentColor"/>',
  cg: '<rect x="4" y="5" width="24" height="22" rx="5"/><circle cx="11" cy="12" r="2.3"/><path d="m5 24 7-6 4 3 6-8 6 7"/>',
  me: '<circle cx="16" cy="10" r="6" fill="currentColor"/><path d="M5 27c0-11 22-11 22 0Z" fill="currentColor"/>',
  settings: '<circle cx="16" cy="16" r="11" stroke-dasharray="3 3.91" stroke-width="5" stroke-linecap="butt"/><circle cx="16" cy="16" r="9" stroke-width="3"/><circle cx="16" cy="16" r="4"/>',
};

// 100 × 100 表盘，外圈留出四个断口，中心图形在小尺寸下也保留实色轮廓。
const dial = `
  <circle cx="50" cy="50" r="48" fill="#171c20"/>
  <g fill="none">
    <circle cx="50" cy="50" r="45" stroke="#737b80" stroke-width="1.3"/>
    <path d="M5 50h4m82 0h4M50 91v4" stroke="#a6adb0" stroke-width="2"/>
    <g stroke="#ff790e">
      <circle cx="50" cy="50" r="45" pathLength="360" stroke-width="3.6" stroke-dasharray="65 25" transform="rotate(12.5 50 50)"/>
      <path d="M50 3v7" stroke-width="3"/>
      <path d="M80 11a49 49 0 0 1 16 22" stroke-width="2"/>
    </g>
  </g>`;

const tactical = {
  moments: `<path d="M33 26h10l3 4 5-12 4 12 3-4h9" fill="none" stroke="currentColor" stroke-width="2.5"/>
    <circle cx="29" cy="46" r="6.5"/><circle cx="71" cy="46" r="6.5"/><circle cx="50" cy="49" r="9"/>
    <path d="M17 66v-2a12 10 0 0 1 21-7q-7 3-8 9zm66 0v-2a12 10 0 0 0-21-7q7 3 8 9zM33 77v-4a17 13 0 0 1 34 0v4z"/>`,
  forum: `<path fill="currentColor" d="M37 35v-3l6-6h33l5 5v23l-6 6h-5v-17l-8-8Z"/>
    <path fill-rule="evenodd" d="M20 44l5-5h35l6 6v20l-5 5H40l-10 8v-8h-5l-5-5zM29 52v6h6v-6zm11 0v6h6v-6zm11 0v6h6v-6z"/>`,
  radio: `<path d="M21 56v-6a29 29 0 0 1 58 0v6h-6v-6a23 23 0 0 0-46 0v6Z"/>
    <rect x="17" y="47" width="14" height="26" rx="7"/><rect x="69" y="47" width="14" height="26" rx="7"/>
    <path d="M37 55v10m6-15v20m7-25v30m7-25v20m6-15v10" stroke="currentColor" stroke-width="3.5"/>`,
  bounty: `<path d="M19 43l18-9v33l-18 9zm21-9 18 17v25l-18-9zm21 17 18-17v33l-18 9z"/>
    <path fill="currentColor" fill-rule="evenodd" d="M59 47C55 42 47 37 47 29a12 12 0 0 1 24 0c0 8-8 13-12 18zm0-23a5 5 0 1 0 0 10 5 5 0 0 0 0-10"/>`,
  oracle: `<path fill="currentColor" d="M42 37Q26 39 20 54l11-6zM73 47l2 6 5 2-5 2-2 6-2-6-5-2 5-2z"/>
    <path fill-rule="evenodd" d="M36 76C17 54 49 18 70 20q7 1 4 7Q66 44 49 46 32 56 36 76ZM63 26a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5"/>
    <path d="M39 53Q32 78 64 82l-6-9 9-7-16 2q-13-1-12-15zM44 31l-13-3q8-6 20-2zM53 46l3 9 4-12z"/>`,
  wallet: `<path fill="currentColor" d="M35 43a16 16 0 1 1 30 0h-3a13 13 0 1 0-24 0zm5 0a10.5 10.5 0 1 1 20 0z"/>
    <path d="M19 43l6-7h7v4h-4l-4 5h45l5 5v3H62l-6 5v9l6 5h12v4H25l-6-6zm40 17 5-4h15v13H64l-5-4Z"/>
    <circle cx="66" cy="62.5" r="3.4" fill="#171c20"/>`,
  feixun: `<path d="M18 45 80 22 58 79 44 60 68 33 37 53Z"/>
    <path fill="currentColor" d="M39 57 62 38 45 57 48 61 39 69ZM17 69l14-12 4 1zm6 6 12-11 2 2z"/>`,
  cg: `<path fill="none" stroke="#fff9ed" stroke-width="4.5" stroke-linejoin="round" d="M23 36h45v38H23zM37 31l1-7 41 5-4 35h-2"/>
    <path d="m24 67 13-14 9 8 6-6 16 14v5H24Z"/><circle cx="55" cy="46" r="5" fill="currentColor"/>`,
  me: `<path d="M30 23h-9v10m49-10h9v10M21 67v10h9m49-10v10h-9" stroke="currentColor" stroke-width="4" fill="none"/>
    <circle cx="50" cy="39" r="12"/><path d="M30 72a20 17 0 0 1 40 0z"/>`,
  settings: `<g transform="translate(50 50)">
      <path d="M-6-30H6l2 8 3 1 7-4 8 8-5 7 1 3 9 2V6l-9 2-1 3 4 7-8 8-7-5-3 1-2 9H-6l-2-9-3-1-7 4-8-8 5-7-1-3-9-2V-6l9-2 1-3-4-7 8-8 7 5 3-1Z"/>
      <circle r="15" fill="#171c20"/><circle r="9" fill="none" stroke="currentColor" stroke-width="5"/>
    </g>`,
};

// 内置矢量图和扩展图片包共用选项、应用键和保存逻辑。
const styles = {
  wuwa,
  classic: { label: '原版', glyphs: classic, size: 32 },
  tactical: { label: '战术橙', glyphs: tactical, size: 100, frame: dial },
};
const sampleKeys = ['feixun', 'radio', 'settings'];
const iconPath = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|webp|svg|avif|jpe?g)$/i;

/** 只登记仓库图片，不接受可执行模板。无效或重复的包不覆盖已有风格。 */
export function registerAppIconPack(pack) {
  const { id, label, icons, preview = [] } = pack ?? {};
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(id) || id in styles) return false;
  if (typeof label !== 'string' || !label.trim() || !icons || typeof icons !== 'object' || Array.isArray(icons)) return false;
  const keys = Object.keys(icons);
  if (!keys.length || keys.some(k => !Object.hasOwn(classic, k) || typeof icons[k] !== 'string' || !iconPath.test(icons[k]))) return false;
  if (!Array.isArray(preview) || preview.some(k => !keys.includes(k))) return false;
  const samples = [...new Set([...preview, ...keys, ...sampleKeys])].slice(0, 3);
  styles[id] = { label: label.trim(), icons: { ...icons }, samples };
  return true;
}

for (const pack of APP_ICON_PACKS) registerAppIconPack(pack);

export function iconStyle(value) {
  if (value == null) return 'wuwa';
  return typeof value === 'string' && Object.hasOwn(styles, value) ? value : 'classic';
}

function symbol(id, style) {
  const { glyphs, size, frame = '' } = styles[style];
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${frame}${glyphs[id]}</svg>`;
}

async function loadPackImage(icon, file, fallback) {
  const doc = icon.ownerDocument;
  const path = 'TerminalIcons/' + file;
  try {
    // 直接打开 dist_card/terminal-preview.html 时可以预览尚未推送的本地图片。
    const url = doc.location?.protocol === 'file:' ? '../' + path : await loadReliableBgUrl(path);
    if (!url || fallback.parentElement !== icon) return;
    const image = doc.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.src = url;
    await image.decode();
    // 切换风格或关闭后，旧请求不得覆盖新图标。
    if (!icon.isConnected || fallback.parentElement !== icon) return;
    fallback.replaceWith(image);
    icon.dataset.style = 'image';
  } catch { /* 无法加载时保留本地图标 */ }
}

function paintIcon(icon, id, style) {
  const entry = styles[style];
  const key = entry.glyphs?.[id] ? style : 'classic';
  icon.dataset.glyph = id;
  icon.dataset.style = key;
  icon.querySelector('svg, img')?.remove();
  icon.insertAdjacentHTML('afterbegin', symbol(id, key));
  if (entry.icons?.[id]) void loadPackImage(icon, entry.icons[id], icon.firstElementChild);
}

function samples(parent, ids, style) {
  for (const id of ids) {
    const node = parent.ownerDocument.createElement('i');
    parent.append(node);
    if (!id) continue;
    node.className = 'fx-app-icon';
    paintIcon(node, id, style);
  }
}

function fillOptions(options) {
  const entries = Object.entries(styles);
  if (options.childElementCount === entries.length) return;
  options.replaceChildren();
  options.classList.toggle('fx-many-packs', entries.length > 3);
  for (const [key, pack] of entries) {
    const label = options.ownerDocument.createElement('label');
    label.innerHTML = '<input type="radio" name="fx-app-icons"><span><span aria-hidden="true"></span><span></span></span>';
    label.firstElementChild.value = key;
    const card = label.lastElementChild;
    card.lastElementChild.textContent = pack.label;
    options.append(label);
    samples(card.firstElementChild, pack.samples || sampleKeys, key);
  }
}

export function syncIconOptions(panel) {
  if (panel?.dataset.phoneHome !== 'apps') return;
  const options = panel?.querySelector?.('#fx-app-icon-options');
  if (!options?.ownerDocument) return;
  fillOptions(options);
  const style = iconStyle(panel.dataset.appIcons);
  for (const radio of options.querySelectorAll('input')) radio.checked = radio.value === style;
  const layout = panel.dataset.appLayout;
  const reset = panel.querySelector('#fx-app-reset-layout');
  if (reset) reset.hidden = !layout || layout === DEFAULT_LAYOUT;
  const preview = panel.querySelector('.fx-paper-icons');
  if (preview && (preview.dataset.style !== style || preview.dataset.layout !== layout)) {
    const cells = appLayout(layout);
    preview.innerHTML = '<div></div><div></div>';
    samples(preview.firstElementChild, cells.slice(0, GRID_SIZE), style);
    samples(preview.lastElementChild, cells.slice(GRID_SIZE), style);
    preview.dataset.style = style;
    preview.dataset.layout = layout;
  }
}

export function paintAppIcons(apps, value) {
  const style = iconStyle(value);
  if (apps.dataset.style === style) return;
  for (const icon of apps.querySelectorAll('.fx-app-icon')) {
    const { homeApp, appTab } = icon.parentElement.dataset;
    const id = homeApp || appTab;
    if (!Object.hasOwn(classic, id)) continue;
    paintIcon(icon, id, style);
  }
  apps.dataset.style = style;
}
