/**
 * @file mobile-home.js
 * @description 手机首页展示、展开与手势。仅打开对话时由聊天页处理已读。
 */
import { buildAssetFallbackChain } from '../../../../shared/utils/cdn-image.js';
import { getHostDoc, getHostWin, isPhoneViewport, safeLocalStorage } from '../../core/host-env.js';
import { navigateTo } from './shell-router.js';
import { showToast } from '../kit/toast.js';
import { paintAppWallpaper } from './app-wallpaper.js';
import { bindIosHome, renderIosHome, refreshIosPlayer } from './ios-home.js';
import { iconStyle, paintAppIcons, syncIconOptions } from './app-icons.js';
import { appLayout, bindAppDrag, DEFAULT_LAYOUT, paintAppLayout } from './app-layout.js';
import { bindPinchClose } from '../kit/gestures.js';
import { hasAnyOpenOverlay } from '../kit/overlay.js';
import { uiHooks, uiState } from '../../core/state.js';
import { getFeixunGroups, getFeixunLogs, getFxUserProfile, getUnreadCounts } from '../../core/storage-config.js';
import { FEIXUN_DB } from '../../data/feixun-db.js';
import { fxResolveAvatar, getDisplayName, isPostludeModeActive } from '../../core/time-quote.js';
import { fxResolveEmojiRenderSrc } from '../../core/emoji-loader.js';
import { parsePicInfoRaw, isValidPic } from '../../core/cg-floor-cards.js';
import { getCgCached, imgUrl, parseSrc } from '../../core/cg-store.js';
import { loadMomentsCoverUrl } from '../../core/moments-media.js';

const ROVER = 'StandingIllus/piaobozhe.webp';
const PHONE_HOME_KEY = 'wuwa.fx.phoneHome';
const DESKTOP_HOME_KEY = 'wuwa.fx.desktopHome';
const APP_ICONS_KEY = 'wuwa.fx.appIcons';
const APP_LAYOUT_KEY = 'wuwa.fx.appLayout';
const OPENING_COVER = 'https://wuwaimages.dpdns.org/v2-beta/opening/cover.png';

export function selectUnreadSender(counts, logs) {
  let total = 0, sender = '', chatKey = '', latest = -1;
  for (const [key, count] of Object.entries(counts)) {
    if (!Number.isFinite(count) || count <= 0) continue;
    total += count;
    const messages = logs[key] || [];
    let incoming;
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (!msg || msg.isUser || msg.type === 'proactive_error') continue;
      incoming = msg;
      break;
    }
    if (!incoming) continue;
    const stamp = Number(incoming.timestamp) || 0;
    if (stamp > latest) {
      latest = stamp;
      // 群消息用发言人的头像，但点击时必须打开原群聊。
      chatKey = key;
      sender = key.startsWith('group_') && incoming.senderName ? incoming.senderName : key;
    }
  }
  return { total, sender, chatKey };
}

function readHomeUnread() {
  const counts = getUnreadCounts();
  return selectUnreadSender(counts, Object.keys(counts).length ? getFeixunLogs() : {});
}

function getHomeUnreadChat() {
  const { chatKey } = readHomeUnread();
  if (!chatKey) return '';
  const contacts = chatKey.startsWith('group_') ? getFeixunGroups() : FEIXUN_DB.characters;
  return Object.hasOwn(contacts, chatKey) ? chatKey : '';
}

let homeMotion, cancelHomeDrag;

// 跟随本机浏览器，不写进角色存档。手机横屏沿用终端已有的设备判断。
function savePreference(key, value) {
  try {
    const storage = safeLocalStorage();
    if (storage) { storage.setItem(key, value); return; }
  } catch { /* 浏览器可能禁止存储 */ }
  showToast('无法保存桌面偏好，本次打开网页期间仍可使用', { type: 'info' });
}

export function setPhoneHome(panel, value, persist = true) {
  panel.dataset.phoneHome = ['wind', 'apps', 'classic'].includes(value) ? value : 'ios';
  if (persist) {
    savePreference(PHONE_HOME_KEY, panel.dataset.phoneHome);
    syncIconOptions(panel);
  }
}

export function setDesktopHome(panel, value, persist = true) {
  panel.dataset.desktopHome = value === 'classic' ? 'classic' : 'wind';
  if (persist) savePreference(DESKTOP_HOME_KEY, panel.dataset.desktopHome);
}

export function usesClassicHome(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  return panel?.dataset?.[desktop ? 'desktopHome' : 'phoneHome'] === 'classic';
}

export function setAppIcons(panel, value, persist = true) {
  panel.dataset.appIcons = iconStyle(value);
  if (persist) {
    syncIconOptions(panel);
    savePreference(APP_ICONS_KEY, panel.dataset.appIcons);
  }
}

export function setAppLayout(panel, value = DEFAULT_LAYOUT) {
  panel.dataset.appLayout = appLayout(value).join(',');
  const apps = panel.querySelector('.fx-app-home');
  if (apps) paintAppLayout(apps, panel.dataset.appLayout);
  savePreference(APP_LAYOUT_KEY, panel.dataset.appLayout);
  syncIconOptions(panel);
}

function appHome() {
  const panel = getHostDoc()?.getElementById?.('fx-main-panel');
  if (panel?.dataset?.phoneHome !== 'apps' || panel.classList.contains('fx-desktop')) return null;
  return panel.querySelector('#fx-view-home.active .fx-app-home');
}

function openHomeApp(app) {
  if (app === 'moments') return uiHooks.openMomentsSubView();
  if (app === 'forum') return uiHooks.openForumSubView();
  if (app === 'wallet') return uiHooks.openWalletView();
  if (app === 'radio') {
    uiHooks.ensureRouteMounted?.('radio:main');
    return uiHooks.openRadioView('home');
  }
  if (app === 'bounty' && !isPostludeModeActive()) {
    return showToast('地区委托仅在后日谈模式下可用', { type: 'info' });
  }
  if (app === 'bounty' || app === 'oracle') navigateTo('discover:' + app);
}

export function stopHomeMotion() {
  cancelHomeDrag?.();
  homeMotion?.cancel();
  homeMotion = null;
}

// 按首页实测位置裁切，立绘和四角的图片始终保持原来的比例。
export function unfoldHome(panel) {
  const center = panel.querySelector('.fx-seams polygon');
  if (!center || !panel.animate || getHostWin().matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (appHome() || (panel.dataset.phoneHome === 'ios' && !panel.classList.contains('fx-desktop'))) {
    homeMotion = panel.animate([{ opacity: 0, scale: '.86' }, { opacity: 1, scale: '1' }], { duration: 280, easing: 'ease-out' });
    return;
  }
  const box = center.ownerSVGElement.getBoundingClientRect(), base = panel.getBoundingClientRect();
  const points = Array.from(center.points, ({ x, y }) =>
    `${box.left - base.left + box.width * x / 100}px ${box.top - base.top + box.height * y / 100}px`);
  const clipPath = `polygon(${points})`;
  homeMotion = panel.animate([
    { clipPath, opacity: 0, scale: '.55', easing: 'ease-out' },
    { clipPath, opacity: 1, scale: '1', offset: .34, easing: 'cubic-bezier(.2,0,.15,1)' },
    { clipPath: 'polygon(0 0,100% 0,100% 100%,0 100%)', opacity: 1, scale: '1' },
  ], 560);
}

export function bindMobileHome(store, panel, switchTab, close, editWorld) {
  let mode, desktopMode, icons, layout;
  try {
    const storage = safeLocalStorage();
    mode = storage?.getItem(PHONE_HOME_KEY);
    desktopMode = storage?.getItem(DESKTOP_HOME_KEY);
    icons = storage?.getItem(APP_ICONS_KEY);
    layout = storage?.getItem(APP_LAYOUT_KEY);
  } catch { /* 手机默认 iOS，电脑默认风车 */ }
  setPhoneHome(panel, mode, false);
  setDesktopHome(panel, desktopMode, false);
  setAppIcons(panel, icons, false);
  panel.dataset.appLayout = appLayout(layout).join(',');
  bindIosHome(store, panel, switchTab, openHomeApp, editWorld, close);
  const cancel = bindAppDrag(store, panel, value => setAppLayout(panel, value));
  cancelHomeDrag = cancel;
  store.add(() => { if (cancelHomeDrag === cancel) cancelHomeDrag = null; });
  store.listen(panel, 'change', ({ target }) => {
    if (!target.checked) return;
    if (!isPhoneViewport()) {
      if (target.name === 'fx-desktop-home') setDesktopHome(panel, target.value);
      return;
    }
    if (target.name === 'fx-phone-home') setPhoneHome(panel, target.value);
    if (target.name === 'fx-app-icons' && panel.dataset.phoneHome === 'apps') setAppIcons(panel, target.value);
  });
  store.add(stopHomeMotion);
  bindPinchClose(store, panel, () => {
    if (panel.classList.contains('fx-anim-down') || hasAnyOpenOverlay()) return false;
    stopHomeMotion();
    return true;
  }, close);
  store.listen(panel, 'click', (ev) => {
    if (uiState.activeRootTab !== 'home') return;
    const button = ev.target.closest('#fx-view-home.active button');
    if (!button) return;
    if (button.dataset.homeApp) return openHomeApp(button.dataset.homeApp);
    const tab = button.dataset.homeTab || button.dataset.appTab;
    if (!tab) return;
    const key = tab === 'feixun' && getHomeUnreadChat();
    if (key) return uiHooks.openChat(key, { preserveDraft: true });
    switchTab(tab);
  });
}

function safeArt(info) {
  return info?.分类 === 'SFW' && isValidPic(info)
    ? imgUrl(info.角色, info.形态, 'SFW', info.场景, info.编号)
    : '';
}

function lastRenderedArt(root) {
  const images = root?.querySelectorAll('.cg-card img[data-cg-src]');
  for (let i = (images?.length || 0) - 1; i >= 0; i--) {
    const url = safeArt(parseSrc(images[i].dataset.cgSrc));
    if (url) return url;
  }
  return '';
}

// 优先使用楼层实际显示的图片（包括切换后的编号），旧楼层未挂载时检查当前分支的正文。
export function latestStoryArt(chat, doc) {
  if (!chat?.length) {
    const floors = doc?.querySelectorAll('#chat .mes[is_user="false"] .mes_text');
    for (let i = (floors?.length || 0) - 1; i >= 0; i--) {
      const url = lastRenderedArt(floors[i]);
      if (url) return url;
    }
    return '';
  }
  for (let i = chat.length - 1; i >= 0; --i) {
    const message = chat[i];
    if (!message || message.is_user || message.is_system) continue;
    const body = message.mes || '';
    if (!/<pic>|data-cg-src/i.test(body)) continue;
    const displayed = lastRenderedArt(doc?.querySelector(`#chat .mes[mesid="${i}"] .mes_text`));
    if (displayed) return displayed;
    const tags = [...body.matchAll(/<pic>([^\n<>]{1,120})<\/pic>/gi)];
    for (let j = tags.length - 1; j >= 0; --j) {
      const path = tags[j][1].trim();
      if (!/\/\d+$/.test(path)) continue;
      const url = safeArt(parsePicInfoRaw(path));
      if (url) return url;
    }
  }
  return '';
}

// 酒馆给无图卡也分配了独立文件名。用缩略图与酒馆自己的问号图比较，避免误判同尺寸的正式卡。
let defaultAvatar;
async function isDefaultCardImage(img) {
  try {
    const doc = img.ownerDocument;
    if (!defaultAvatar) {
      defaultAvatar = doc.createElement('img');
      defaultAvatar.src = '/img/ai4.png';
    }
    await defaultAvatar.decode();
    if (img.naturalWidth !== defaultAvatar.naturalWidth || img.naturalHeight !== defaultAvatar.naturalHeight) return false;
    const canvas = doc.createElement('canvas');
    canvas.width = 16;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const sample = image => {
      ctx.clearRect(0, 0, 16, 24);
      ctx.drawImage(image, 0, 0, 16, 24);
      return ctx.getImageData(0, 0, 16, 24).data;
    };
    const reference = sample(defaultAvatar);
    return sample(img).every((value, i) => value === reference[i]);
  } catch { return false; }
}

const imageJobs = new WeakMap();
async function showImage(tile, src, { cached = false, mirrors = false, card = false } = {}) {
  const img = tile.querySelector('img');
  if (imageJobs.get(img)?.src === src) return;
  const job = { src };
  imageJobs.set(img, job);
  tile.classList.remove('has-image');
  img.removeAttribute('src');
  if (!src) return;
  const local = cached ? await getCgCached(src).catch(() => null) : null;
  const urls = mirrors ? buildAssetFallbackChain(src) : [src];
  if (local) urls.unshift(local);
  if (card && src !== OPENING_COVER) urls.push(OPENING_COVER);
  for (const url of urls) {
    if (imageJobs.get(img) !== job || !tile.isConnected) return;
    img.src = url;
    try {
      await img.decode();
      if (card && url !== OPENING_COVER && await isDefaultCardImage(img)) continue;
      if (imageJobs.get(img) !== job) return;
      tile.classList.add('has-image');
      return;
    } catch { /* 使用下一个镜像，全部失败时保留本地图案 */ }
  }
  if (imageJobs.get(img) === job) {
    imageJobs.delete(img);
    img.removeAttribute('src');
  }
}

const tileFor = (key) => !appHome() && getHostDoc()?.querySelector?.(`#fx-view-home.active .fx-pinwheel [data-home-tab="${key}"]`);

export function updateHomeMessages() {
  const apps = appHome() || getHostDoc()?.querySelector?.('#fx-main-panel[data-phone-home="ios"]:not(.fx-desktop) #fx-view-home.active .fx-app-home');
  const tile = apps ? apps.querySelector('[data-app-tab="feixun"]') : tileFor('feixun');
  if (!tile) return;
  const { total, sender } = readHomeUnread();
  const mark = tile.querySelector('.fx-home-count, .fx-app-badge');
  mark.hidden = !total;
  mark.textContent = total > 99 ? '99+' : String(total);
  const name = sender ? getDisplayName(sender) || sender : '';
  tile.setAttribute('aria-label', total ? `飞讯，${total}条未读${name ? '，最近来自' + name : ''}` : '飞讯');
  if (apps) return;
  tile.classList.toggle('is-unread', Boolean(total));
  tile.querySelector('.fx-sender-fallback').textContent = name.slice(0, 1) || '✦';
  void showImage(tile, sender ? fxResolveAvatar(sender) || '' : ROVER, { mirrors: !sender });
}

let recordRevision = 0;
export async function updateHomeRecord() {
  if (refreshIosPlayer()) return;
  const tile = tileFor('discover');
  if (!tile) return;
  const revision = ++recordRevision;
  const album = uiHooks.getPlayingCover?.();
  tile.classList.toggle('is-playing', Boolean(album));
  const cover = album || await loadMomentsCoverUrl();
  // 读取本机动态背景时可能已恢复播放，不能盖住新的专辑封面。
  if (revision !== recordRevision || !tile.isConnected) return;
  return showImage(tile, cover);
}

export function updateHomeArt() {
  const tile = tileFor('cg');
  if (!tile) return;
  const chat = getHostWin()?.SillyTavern?.getContext?.()?.chat;
  const cover = latestStoryArt(chat, getHostDoc()) || imgUrl('女漂泊者', '默认', 'SFW', '通用', 1);
  void showImage(tile, cover, { cached: true });
}

export function renderMobileHome() {
  if (renderIosHome()) {
    updateHomeMessages();
    uiHooks.updateDiscoverBadge?.();
    uiHooks.refreshOracleDiscoverDot?.();
    return;
  }
  const apps = appHome();
  if (apps) {
    const panel = apps.closest('#fx-main-panel');
    paintAppLayout(apps, panel.dataset.appLayout);
    paintAppIcons(apps, panel.dataset.appIcons);
    paintAppWallpaper(apps.querySelector('.fx-app-wall'));
    updateHomeMessages();
    uiHooks.updateDiscoverBadge?.();
    uiHooks.refreshOracleDiscoverDot?.();
    return;
  }
  const me = tileFor('me');
  if (!me) return;
  updateHomeMessages();
  uiHooks.updateDiscoverBadge?.();
  updateHomeRecord();
  const ctx = getHostWin()?.SillyTavern?.getContext?.();
  const card = ctx?.characters?.[ctx.characterId];
  const file = card?.avatar;
  const cover = file && file !== 'none' ? '/characters/' + encodeURIComponent(file) : OPENING_COVER;
  void showImage(me, card ? cover : '', { card: true });
  const avatar = getFxUserProfile().avatar;
  void showImage(me.querySelector('.fx-orbit'), /^https?:/i.test(avatar) ? fxResolveEmojiRenderSrc(avatar) : avatar);
  updateHomeArt();
}
