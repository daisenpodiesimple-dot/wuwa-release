/** 通用设置里的快捷入口。仅控制本卡脚本按钮，不读写玩家的快速回复集。 */
import { getHostWindow } from '../../../shared/bridge/host.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { listenHostEvent, WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { QUICK_ITEMS, isQuickEmoji, quickNames, quickPrefs, readQuickPrefs } from '../../../shared/contracts/quick-buttons.js';
import { showToast } from './kit/toast.js';
import { bindSmoothDetails, setConditionalVisible } from './kit/conditional-fold.js';

const hub = () => getHostWindow()?.[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB]?.quickButtons;
const presets = ['📱', '🖥️', '💻', '⚙️', '🎮', '✨', '🎬', '🎞️', '📜', '🧭', '🗺️', '🌊', '📚', '📖', '📕', '🌐', '🔄', '☁️'];

export function bindBallVisibility(doc, store) {
  const refresh = () => {
    const prefs = readQuickPrefs();
    const hidden = !prefs.ball && prefs.terminal.on && hub()?.canHideBall?.() === true;
    doc.getElementById('fx-floating-ball')?.classList.toggle('fx-ball-disabled', hidden);
  };
  listenHostEvent(store, WUWA_EVENTS.QUICK_CHANGED, refresh);
  store.listen(getHostWindow(), 'focus', refresh);
  store.listen(doc, 'visibilitychange', refresh);
  refresh();
}

export function bindQuickSettings(doc, store) {
  const section = doc.getElementById('fx-quick-settings');
  if (!section) return;
  const find = sel => section.querySelector(sel);
  const rows = find('#fx-quick-items');
  const picker = find('#fx-quick-picker');
  const preview = find('#fx-quick-preview');
  const input = picker.querySelector('input');
  const ball = doc.getElementById('fx-show-ball');
  const note = find('[role="status"]');
  // 其他设置子页挂载时会重新绑定整个设置面板。
  const card = section.querySelector('.fx-set-card');
  card.insertBefore(picker, rows.nextSibling);
  setConditionalVisible(picker, false, { hidden: true, display: 'block', immediate: true });
  rows.replaceChildren();
  find('#fx-quick-presets').replaceChildren();
  let selected = null, saving = false;
  const controls = new Map();

  for (const item of QUICK_ITEMS) {
    const row = doc.createElement('div');
    row.className = 'fx-quick-row';
    row.dataset.quick = item.id;
    row.innerHTML = '<button type="button" class="fx-quick-icon" data-action="quick-icon" aria-controls="fx-quick-picker"></button>' +
      '<b></b><label class="fx-toggle"><input type="checkbox"><span class="fx-slider"></span></label>';
    const button = row.querySelector('button'), toggle = row.querySelector('input');
    row.querySelector('b').textContent = item.title;
    button.setAttribute('aria-label', '更换' + item.title + '图标');
    toggle.setAttribute('aria-label', '显示' + item.title);
    rows.append(row);
    controls.set(item.id, { row, button, toggle });
    store.listen(toggle, 'change', () => {
      const next = readQuickPrefs();
      next[item.id].on = toggle.checked;
      const restore = item.id === 'terminal' && !toggle.checked && !next.ball;
      void save(next, restore ? '已自动开启悬浮球' : '');
    });
  }
  for (const icon of presets) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.dataset.action = 'quick-preset';
    btn.textContent = icon;
    find('#fx-quick-presets').append(btn);
  }

  function paint() {
    const prefs = readQuickPrefs();
    const names = quickNames(prefs);
    ball.checked = prefs.ball || !hub()?.canHideBall?.();
    setConditionalVisible(doc.getElementById('fx-ball-options'), ball.checked, { hidden: true, display: 'block' });
    doc.getElementById('fx-ball-entry-note').textContent = prefs.terminal.on
      ? '关闭后可从快速回复栏打开终端' : '关闭时会自动开启「终端」快捷按钮';
    find('#fx-quick-count').textContent = names.length ? names.length + ' 项' : '已关闭';
    for (const [id, { button, toggle }] of controls) {
      button.textContent = prefs[id].icon || '＋';
      button.title = prefs[id].icon ? '更换表情' : '添加表情';
      button.setAttribute('aria-expanded', String(selected?.id === id));
      toggle.checked = prefs[id].on;
    }
    preview.replaceChildren(...names.map(({ name, id }) => {
      const chip = doc.createElement('button');
      chip.type = 'button';
      chip.dataset.action = 'quick-icon';
      chip.dataset.quick = id;
      chip.setAttribute('aria-label', '更换' + name + '的表情');
      chip.textContent = name;
      return chip;
    }));
    if (!names.length) preview.textContent = '快速回复栏不显示本卡按钮';
  }

  function select(item) {
    const switching = Boolean(selected && item && selected !== item);
    selected = item;
    if (switching) setConditionalVisible(picker, false, { hidden: true, display: 'block', immediate: true });
    if (item) {
      controls.get(item.id).row.after(picker);
      input.value = '';
    }
    setConditionalVisible(picker, Boolean(item), { hidden: true, display: 'block' });
    note.textContent = '';
    paint();
  }

  async function save(next, message = '') {
    if (saving) { paint(); return false; }
    saving = true;
    try {
      const ok = await hub()?.apply(quickPrefs(next));
      if (store._disposed) return false;
      if (!ok) {
        showToast('快捷入口未保存，请检查酒馆助手脚本是否已启用', { type: 'warning' });
        return false;
      }
      select(null);
      if (!next.ball && next.terminal.on && !hub()?.canHideBall?.()) {
        message = '未检测到终端按钮，已保留悬浮球';
      }
      note.textContent = message;
      if (message) showToast(message, { type: 'info' });
      return true;
    } finally {
      saving = false;
      if (!store._disposed) paint();
    }
  }
  store.listen(ball, 'change', () => {
    const prefs = readQuickPrefs();
    prefs.ball = ball.checked;
    const enable = !prefs.ball && !prefs.terminal.on;
    if (enable) prefs.terminal.on = true;
    void save(prefs, enable ? '已开启「终端」快捷按钮' : '');
  });
  function applyIcon(value) {
    if (!selected) return;
    if (value !== '' && !isQuickEmoji(value)) {
      showToast('请输入一个表情', { type: 'warning' });
      return;
    }
    const prefs = readQuickPrefs();
    prefs[selected.id].icon = value;
    void save(prefs);
  }
  store.listen(input, 'keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (input.value.trim()) applyIcon(input.value.trim());
    else showToast('请输入一个表情', { type: 'warning' });
  });
  store.listen(section, 'click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn || saving) return;
    const action = btn.dataset.action;
    if (action === 'quick-icon') {
      const item = QUICK_ITEMS.find(i => i.id === btn.closest('[data-quick]').dataset.quick);
      const fromPreview = preview.contains(btn);
      select(selected === item ? null : item);
      if (fromPreview) controls.get(item.id).button.focus();
    } else if (action === 'quick-reset') {
      void save(quickPrefs(), !ball.checked ? '已自动开启悬浮球' : '');
    } else if (action === 'quick-preset') applyIcon(btn.textContent);
    else if (action === 'quick-original') applyIcon(selected?.icon);
    else if (action === 'quick-clear') applyIcon('');
    else if (action === 'quick-apply') {
      if (input.value.trim()) applyIcon(input.value.trim());
      else showToast('请输入一个表情', { type: 'warning' });
    }
  });
  bindSmoothDetails(section, card, store);
  store.listen(section, 'toggle', () => select(null));
  listenHostEvent(store, WUWA_EVENTS.QUICK_CHANGED, paint);
  paint();
  return { resetAll: () => save(quickPrefs()) };
}
