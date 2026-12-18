/**
 * @file ios-widgets.js
 * @description 主屏 2×2 时钟/天气与先约电台小组件数据渲染，以及世界书/漂泊行迹跨包平滑交接。
 */
import { WUWA_EVENTS, dispatchHostEvent } from '../../../../shared/contracts/events.js';
import { getHostWin, safeLocalStorage } from '../../core/host-env.js';
import { readMvuSnapshot } from '../../core/services/mvu-bridge.js';
import { getCurrentGameTime, getCurrentWorldPlace } from '../../core/time-quote.js';
import { uiHooks } from '../../core/state.js';
import { showToast } from '../kit/toast.js';
import { getAnchorRect } from './ios-motion.js';
import { suspendTerminalPanel } from './pc-companion.js';

const EV_PLOT_OPEN = WUWA_EVENTS.PLOT_OPEN || 'wuwa:plot-open';
const EV_WORLDBOOK_OPEN = WUWA_EVENTS.WORLDBOOK_OPEN || 'wuwa:worldbook-open';

function field(root, name, value) {
  const el = root.querySelector(`[data-field="${name}"]`);
  if (el && el.textContent !== value) el.textContent = value;
}

function classifyWeatherTone(weather, clock) {
  const w = String(weather || '');
  if (/雨|雷|暴|雾|雪/.test(w)) return 'rain';
  const hour = Number(String(clock || '').split(':')[0]);
  if (Number.isFinite(hour) && (hour >= 19 || hour < 6)) return 'night';
  return 'clear';
}

export function readWorld(root) {
  const stat = readMvuSnapshot().statData || {};
  const world = stat.世界 || {};
  const time = String(world.当前时间 || getCurrentGameTime());
  const clock = time.match(/\d{1,2}:\d{2}/)?.[0] || '';
  const place = String(world.所在地点 || getCurrentWorldPlace() || '地点待更新');
  field(root, 'time', clock || '—:—');
  const dateText = clock ? time.replace(clock, '').trim() : time;
  field(root, 'date', dateText || '索拉里斯历');
  const area = place.split(/[·/－—-]/).pop().trim();
  field(root, 'place', place.length > 8 && area ? area : place);
  const weather = String(world.天气 || '晴');
  const mood = typeof world.环境状态 === 'string' ? world.环境状态.split(/[、，,。]/)[0].trim() : '';
  field(root, 'weather', mood && weather.length + mood.length <= 9 ? `${weather} · ${mood}` : weather);
  const clockBtn = root.querySelector('.ios-clock');
  if (clockBtn) {
    clockBtn.title = `${place} · 点击编辑时间、地点和天气`;
    clockBtn.dataset.weatherTone = classifyWeatherTone(weather, clock);
  }
  const player = stat.玩家;
  if (player?.是否是漂泊者 === false) return 'neutral';
  return player?.性别 === '男' ? 'male' : player?.性别 === '女' ? 'female' : 'neutral';
}

export function paintPlayer(root) {
  const state = uiHooks.homePlayer?.() || {};
  const player = root.querySelector('.ios-player');
  if (!player) return false;
  const cover = player.querySelector('.ios-album img');
  const aura = player.querySelector('.ios-player-aura');
  const url = state.cover || '';
  if (cover && (cover.getAttribute('src') || '') !== url) {
    cover.hidden = true;
    if (url) {
      cover.src = url;
      cover.decode().then(() => {
        if (cover.getAttribute('src') === url) cover.hidden = false;
      }).catch(() => {});
    } else {
      cover.removeAttribute('src');
    }
  }
  if (aura) {
    const nextBg = url ? `url("${url.replace(/"/g, '\\"')}")` : '';
    if (aura.style.backgroundImage !== nextBg) aura.style.backgroundImage = nextBg;
    aura.classList.toggle('has-cover', Boolean(url));
  }
  field(root, 'track', state.track?.title || '先约电台');
  field(root, 'artist', state.track?.artist || state.track?.album || '点击选择乐曲');
  const playing = Boolean(state.playing);
  player.classList.toggle('is-playing', playing);
  const play = player.querySelector('[data-ios="toggle"]');
  const label = playing ? '暂停' : '播放';
  if (play && play.getAttribute('aria-label') !== label) {
    play.setAttribute('aria-label', label);
    play.querySelector('path')?.setAttribute('d', playing ? 'M4 3h4v14H4zm8 0h4v14h-4z' : 'M5 3v14l12-7z');
  }
  const progress = Math.max(0, Math.min(1, Number(state.elapsed / state.duration) || 0));
  const bar = player.querySelector('.ios-progress i');
  if (bar) bar.style.width = `${progress * 100}%`;
  return playing;
}

export function readWorldbookQuickState() {
  try {
    const win = getHostWin();
    const live = win?.WUWA_WB_CTRL?.getState?.();
    if (live && typeof live === 'object') {
      return {
        autoMode: typeof live.autoMode === 'boolean' ? live.autoMode : null,
        floatVisible: typeof live.floatVisible === 'boolean' ? live.floatVisible : null,
      };
    }
    const config = win?.SWITCHER_CONFIG;
    const settings = JSON.parse(safeLocalStorage()?.getItem(config?.storageKey || 'wuwa_wb_v4_0_settings') || 'null');
    return {
      autoMode: typeof settings?.autoMode === 'boolean' ? settings.autoMode : (config ? true : null),
      floatVisible: typeof settings?.floatVisible === 'boolean' ? settings.floatVisible : (config ? true : null),
    };
  } catch {
    return { autoMode: null, floatVisible: null };
  }
}

export function autoLight() {
  return readWorldbookQuickState().autoMode;
}

export async function hostAction(name, closeOrOpts) {
  const opts = typeof closeOrOpts === 'function' ? { close: closeOrOpts } : (closeOrOpts || {});
  const { panel = null, anchorEl = null, returnTab = 'home', close = null } = opts;
  const win = getHostWin();
  const tip = message => showToast(message, { type: 'info' });
  const suspendOrClose = async () => {
    if (panel?.classList) suspendTerminalPanel(panel);
    else if (typeof close === 'function') await close();
  };
  const activeTheme = panel?.dataset?.theme === 'light' ? 'light' : 'dark';

  try {
    if (name === 'plot') {
      const detail = {
        source: 'terminal',
        anchorRect: getAnchorRect(anchorEl),
        returnToTerminal: true,
        returnTab,
        theme: activeTheme,
      };
      const res = dispatchHostEvent(EV_PLOT_OPEN, detail, { allTargets: true, cancelable: true });
      if (!res.defaultPrevented) tip('请先在酒馆加载对应模块');
      else await suspendOrClose();
      return res.defaultPrevented;
    }

    if (name === 'book') {
      const detail = {
        source: 'terminal',
        anchorRect: getAnchorRect(anchorEl),
        returnToTerminal: true,
        returnTab,
        theme: activeTheme,
      };
      const res = dispatchHostEvent(EV_WORLDBOOK_OPEN, detail, { allTargets: true, cancelable: true });
      if (!res.defaultPrevented) tip('请先在酒馆加载对应模块');
      else await suspendOrClose();
      return res.defaultPrevented;
    }

    if (name === 'auto') {
      const res = dispatchHostEvent(
        EV_WORLDBOOK_OPEN,
        { source: 'terminal', action: 'toggle-auto' },
        { allTargets: true, cancelable: true }
      );
      if (!res.defaultPrevented) tip('请先在酒馆加载对应模块');
      return res.defaultPrevented;
    }

    if (name === 'float') {
      const res = dispatchHostEvent(
        EV_WORLDBOOK_OPEN,
        { source: 'terminal', action: 'toggle-float' },
        { allTargets: true, cancelable: true }
      );
      if (!res.defaultPrevented) tip('请先在酒馆加载对应模块');
      return res.defaultPrevented;
    }

    if (name === 'update') {
      const hub = win?.__WUWA_V2_SYNC_HUB__;
      if (hub?.runSyncCheck) await hub.runSyncCheck({ manual: true });
      else tip('请先在酒馆加载对应模块');
      return Boolean(hub?.runSyncCheck);
    }
    return false;
  } catch {
    tip('请先在酒馆加载对应模块');
    return false;
  }
}
