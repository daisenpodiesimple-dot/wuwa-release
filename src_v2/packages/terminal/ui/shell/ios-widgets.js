/**
 * @file ios-widgets.js
 * @description 主屏读取游戏时间和电台状态，宿主未加载的功能给出明确提示。
 */
import { WUWA_EVENTS, dispatchHostEvent } from '../../../../shared/contracts/events.js';
import { getHostWin, safeLocalStorage } from '../../core/host-env.js';
import { readMvuSnapshot } from '../../core/services/mvu-bridge.js';
import { getCurrentGameTime, getCurrentWorldPlace } from '../../core/time-quote.js';
import { uiHooks } from '../../core/state.js';
import { showToast } from '../kit/toast.js';

function field(root, name, value) {
  const el = root.querySelector('[data-field="' + name + '"]');
  if (el.textContent !== value) el.textContent = value;
}

export function readWorld(root) {
  const stat = readMvuSnapshot().statData || {};
  const world = stat.世界 || {};
  const time = String(world.当前时间 || getCurrentGameTime());
  const clock = time.match(/\d{1,2}:\d{2}/)?.[0];
  const place = String(world.所在地点 || getCurrentWorldPlace() || '地点待更新');
  field(root, 'time', clock || '—:—');
  field(root, 'date', clock ? time.replace(clock, '').trim() : time);
  const area = place.split(/[·/－—-]/).pop().trim();
  field(root, 'place', place.length > 8 && area ? area : place);
  const weather = String(world.天气 || '天气待更新');
  const mood = typeof world.环境状态 === 'string' ? world.环境状态.split(/[、，,。]/)[0].trim() : '';
  field(root, 'weather', mood && weather.length + mood.length <= 9 ? weather + ' · ' + mood : weather);
  root.querySelector('.ios-clock').title = place + ' · 点击编辑时间、地点和天气';
  const player = stat.玩家;
  if (player?.是否是漂泊者 === false) return 'neutral';
  return player?.性别 === '男' ? 'male' : player?.性别 === '女' ? 'female' : 'neutral';
}

export function paintPlayer(root) {
  const state = uiHooks.homePlayer?.() || {};
  const player = root.querySelector('.ios-player');
  const cover = player.querySelector('img');
  const url = state.cover || '';
  if ((cover.getAttribute('src') || '') !== url) {
    cover.hidden = true;
    if (url) {
      cover.src = url;
      cover.decode().then(() => { if (cover.getAttribute('src') === url) cover.hidden = false; }).catch(() => {});
    } else cover.removeAttribute('src');
  }
  field(root, 'track', state.track?.title || '先约电台');
  field(root, 'artist', state.track?.artist || state.track?.album || '点击选择乐曲');
  const playing = !!state.playing;
  player.classList.toggle('is-playing', playing);
  const play = player.querySelector('[data-ios="toggle"]');
  const label = playing ? '暂停' : '播放';
  if (play.getAttribute('aria-label') !== label) {
    play.setAttribute('aria-label', label);
    play.querySelector('path').setAttribute('d', playing ? 'M4 3h4v14H4zm8 0h4v14h-4z' : 'M5 3v14l12-7z');
  }
  const progress = Math.max(0, Math.min(1, Number(state.elapsed / state.duration) || 0));
  player.querySelector('.ios-progress i').style.width = progress * 100 + '%';
  return playing;
}

export function autoLight() {
  try {
    const win = getHostWin();
    const config = win?.SWITCHER_CONFIG;
    const settings = JSON.parse(safeLocalStorage()?.getItem(config?.storageKey || 'wuwa_wb_v4_0_settings') || 'null');
    return settings?.autoMode ?? (config ? true : null);
  } catch { return null; }
}

export async function hostAction(name, close) {
  const win = getHostWin();
  const tip = message => showToast(message, { type: 'info' });
  try {
    if (name === 'plot') {
      const opened = dispatchHostEvent(WUWA_EVENTS.PLOT_OPEN, { source: 'terminal-home' }, { allTargets: true, cancelable: true });
      if (!opened.defaultPrevented) tip('请先在酒馆加载漂泊行迹');
      else await close();
      return;
    }
    if (name === 'update') {
      const hub = win?.__WUWA_V2_SYNC_HUB__;
      if (hub?.runSyncCheck) await hub.runSyncCheck({ manual: true });
      else tip('请在酒馆加载更新组件后再检查');
      return;
    }
    const doc = win.document;
    const emit = win.eventEmit || globalThis.eventEmit;
    const event = (win.getButtonEvent || globalThis.getButtonEvent)?.('📚 世界书控制');
    const alreadyOpen = !!doc.getElementById('wb-switcher-panel');
    if (!alreadyOpen && event && emit) await emit(event);
    const panel = doc.getElementById('wb-switcher-panel');
    if (!panel) return tip('请先在酒馆加载世界书控制');
    if (name === 'auto') {
      const toggle = panel.querySelector('#wb-toggle-auto');
      if (!toggle) return tip('未找到世界书自动控灯开关');
      toggle.click();
      if (!alreadyOpen) panel.querySelector('#wb-switcher-close')?.click();
    } else await close();
  } catch { tip('此功能需要在酒馆里打开'); }
}
