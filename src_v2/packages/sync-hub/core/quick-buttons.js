/** 四项快捷入口由同一脚本按固定顺序注册，名称变化时同步更换事件。 */
import { QUICK_KEY, isManagedName, quickNames, quickPrefs, readQuickPrefs } from '../../../shared/contracts/quick-buttons.js';
import { dispatchHostEvent, WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { getHostWindow, writeStorageJson } from '../../../shared/bridge/host.js';
import { resolveTavernFn } from '../../../shared/bridge/tavern-api.js';
import { listenTavernEvent } from '../../../shared/bridge/lifecycle.js';
import { toast } from './host-env.js';

export function bindQuickButtons(store, runSyncCheck) {
  const read = resolveTavernFn('getScriptButtons');
  const replace = resolveTavernFn('replaceScriptButtons');
  const buttonEvent = resolveTavernFn('getButtonEvent');
  const actions = {
    terminal: [WUWA_EVENTS.TERMINAL, { tab: 'home' }],
    plot: [WUWA_EVENTS.PLOT_OPEN, { action: 'toggle' }],
    book: [WUWA_EVENTS.WORLDBOOK_OPEN, { action: 'toggle' }],
  };
  let stops = [], ready = false, busy = false, terminalEvent = null;
  const canHideBall = () => ready && enabled(terminalEvent);
  function enabled(event) {
    if (!event || store._disposed) return false;
    try {
      const map = resolveTavernFn('getAllEnabledScriptButtons')?.();
      return Object.values(map || {}).some(items => items.some(item => item.button_id === event));
    } catch { return false; }
  }
  const notify = () => dispatchHostEvent(WUWA_EVENTS.QUICK_CHANGED);
  function clear() {
    for (const stop of stops) stop();
    stops = [];
  }
  store.add(() => { ready = false; clear(); notify(); });

  function activate(id) {
    if (store._disposed || !ready) return;
    if (id === 'sync') return runSyncCheck({ manual: true });
    const [event, detail] = actions[id];
    const result = dispatchHostEvent(event, detail, { cancelable: true });
    if (!result.defaultPrevented) toast('warning', '暂时无法打开，请稍后重试');
  }

  const equal = (a, b) => Array.isArray(a) && a.length === b.length &&
    a.every((item, i) => item.name === b[i].name && item.visible === b[i].visible);

  async function apply(raw, persist = true) {
    if (busy || store._disposed || !read || !replace || !buttonEvent || !resolveTavernFn('eventOn')) return false;
    busy = true;
    const prefs = quickPrefs(raw);
    const desired = quickNames(prefs);
    const nextStops = [];
    let before, changed = false, nextTerminal = null;
    try {
      const current = await read();
      if (store._disposed || !Array.isArray(current)) return false;
      before = current.map(b => ({ ...b }));
      const other = before.filter(b => !isManagedName(b.name));
      const after = [...desired.map(({ name }) => ({ name, visible: true })), ...other];
      changed = !equal(before, after);
      if (changed) {
        await replace(after);
        if (store._disposed) return false;
        if (!equal(await read(), after)) throw new Error('按钮未生效');
        if (store._disposed) return false;
      }
      for (const { id, name } of desired) {
        const event = buttonEvent(name);
        if (!event) throw new Error('按钮事件不可用');
        if (id === 'terminal') nextTerminal = event;
        nextStops.push(listenTavernEvent(null, event, () => activate(id)));
      }
      if (persist && !prefs.ball && !enabled(nextTerminal)) prefs.ball = true;
      if (persist && !writeStorageJson(QUICK_KEY, prefs)) {
        throw new Error('设置未保存');
      }
      clear();
      stops = nextStops;
      terminalEvent = nextTerminal;
      ready = true;
      return true;
    } catch (err) {
      for (const stop of nextStops) stop();
      if (changed && !store._disposed) {
        try {
          await replace(before);
          if (!equal(await read(), before)) ready = false;
        } catch { ready = false; }
      }
      console.warn('[WuWa] 快速回复栏设置未生效', err);
      return false;
    } finally {
      busy = false;
      if (!store._disposed) notify();
    }
  }

  const win = getHostWindow();
  if (win?.addEventListener) store.listen(win, 'storage', e => {
    if (e.key === QUICK_KEY && !busy) void apply(readQuickPrefs(), false);
  });
  return { apply, canHideBall, start: () => apply(readQuickPrefs(), false), get ready() { return ready; } };
}
