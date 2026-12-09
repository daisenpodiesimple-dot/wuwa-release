/**
 * @file panel-tab-stories.js
 * @description 主控制面板「✍️ 剧情」与「🎬 梗概」标签页批量渲染与委托策略/开关交互
 */

import { isValidUid } from '../../../shared/utils/common.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG } from '../data/config.js';
import { getJQ, getMessageVars, toast } from '../core/host-env.js';
import { SWITCHER_STATE, currentData, uiHooks } from '../core/state.js';
import {
  matchSimpTradMode,
  getFullContextVar,
  getStoryDisplayText,
  getStoryActivationState,
} from '../core/entry-scanner.js';
import { applyChanges } from '../core/worldbook-ops.js';
import { toggleStrategy } from '../core/blue-strategy-sync.js';

let currentKind = 'story';
let storyItemByUid = new Map();

const STRATEGY_LABEL_MAP = {
  manualBlue: { text: '🔵常驻', icon: '🔵 ' },
  tempBlue: { text: '🔷临时', icon: '🔷 ' },
  autoBlue: { text: '🔷自动', icon: '🔷 ' },
  green: { text: '🟢触', icon: '⚡️ ' },
};

function renderStoryOrSummaryGlobalBtns(kind) {
  const $ = getJQ();
  if (!$) return;
  currentKind = kind;
  const isStory = kind === 'story';
  const color = isStory ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.summaryOn;
  const icon = isStory ? '✍️' : '🎬';
  const prefix = isStory ? 'wb-story' : 'wb-summary';

  $('#wb-global-btns').html(
    `<button id='${prefix}-all-on' class='wb-gbtn-lg' data-action='stories-all-on' data-kind='${kind}' style='background:${color};'>${icon} 全部开启</button>` +
      `<button id='${prefix}-all-off' class='wb-gbtn-lg' data-action='stories-all-off' data-kind='${kind}' style='background:${SWITCHER_CONFIG.colors.inactive};'>⛔ 全部关闭</button>`
  );
}

async function renderStoryOrSummaryList(kind) {
  const $ = getJQ();
  if (!$) return;
  currentKind = kind;
  const $list = $('#wb-switcher-list');
  const isStory = kind === 'story';
  const sourceList = isStory ? currentData.stories : currentData.summaries;
  const emptyText = isStory
    ? '未找到当前模式下的剧情条目(需包含✍️)'
    : '未找到当前模式下的梗概条目(需包含🎬️)';
  const onColor = isStory ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.summaryOn;
  const btnPrefix = isStory ? 'wb-btn-story' : 'wb-btn-summary';

  const mode = SWITCHER_STATE.simpTradMode;
  const visibleItems = sourceList.filter((s) => matchSimpTradMode(s.simpTrad, mode));
  storyItemByUid = new Map(visibleItems.map((s) => [String(s.uid), s]));

  if (visibleItems.length === 0) {
    $list.html(`<div class='wb-msg-muted'>${emptyText}</div>`);
    return;
  }

  const msgVars = await getMessageVars(-1);
  const scanText = await getFullContextVar(msgVars);
  const displayText = await getStoryDisplayText(msgVars);

  const parts = [];
  for (const item of visibleItems) {
    const stState = getStoryActivationState(item, scanText, displayText);
    const meta = STRATEGY_LABEL_MAP[stState.mode] || STRATEGY_LABEL_MAP.green;
    const strategyMode = stState.mode || 'green';

    let displayName = escHtml(item.name.replace(/🎬\uFE0F?|✍️/g, '').trim());
    let nameCls = 'wb-story-name';
    if (!item.enabled) {
      nameCls += ' is-disabled';
    } else if (stState.active) {
      displayName = meta.icon + displayName;
      nameCls += isStory ? ' is-active' : ' is-active-sum';
    }

    parts.push(
      `<div class='wb-item-row' data-name='${escHtml(item.name)}'>` +
        `<div class='${nameCls}'>${displayName}</div>` +
        `<div class='wb-item-actions'>` +
          `<button class='wb-strategy-btn ${btnPrefix}-strategy' data-action='story-strategy' data-uid='${item.uid}' data-mode='${strategyMode}'>${meta.text}</button>` +
          `<button class='wb-toggle-btn ${btnPrefix}-toggle' data-action='story-toggle' data-uid='${item.uid}' style='background:${item.enabled ? onColor : SWITCHER_CONFIG.colors.inactive};'>${item.enabled ? 'ON' : 'OFF'}</button>` +
        `</div>` +
      `</div>`
    );
  }

  $list.html(parts.join(''));
}

async function batchToggleStoriesOrSummaries(kind, enable) {
  const isStory = kind === 'story';
  const items = isStory ? currentData.stories : currentData.summaries;
  const label = isStory ? '剧情' : '梗概';
  const mode = SWITCHER_STATE.simpTradMode;
  const visible = items.filter((s) => matchSimpTradMode(s.simpTrad, mode));
  if (!visible.length) return;
  await applyChanges(
    visible[0].bookName,
    visible.map((s) => ({ uid: s.uid, enable })),
    false,
    { skipUiRefresh: true }
  );
  toast('success', `已${enable ? '开启' : '关闭'}当前模式所有${label}`);
  uiHooks.loadDataAndRender();
  uiHooks.refreshFloatingWindowContent();
}

export function getStoriesTabActions() {
  return {
    'stories-all-on': async (_e, actionEl) => {
      const kind = actionEl.getAttribute('data-kind') || currentKind;
      await batchToggleStoriesOrSummaries(kind, true);
    },
    'stories-all-off': async (_e, actionEl) => {
      const kind = actionEl.getAttribute('data-kind') || currentKind;
      await batchToggleStoriesOrSummaries(kind, false);
    },
    'story-toggle': async (_e, actionEl) => {
      const uidKey = actionEl.getAttribute('data-uid') || '';
      const target = storyItemByUid.get(uidKey);
      if (!target || !isValidUid(target.uid)) return;
      const nextState = !target.enabled;
      const onColor =
        currentKind === 'story' ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.summaryOn;
      await applyChanges(target.bookName, [{ uid: target.uid, enable: nextState }]);
      target.enabled = nextState;
      actionEl.style.background = nextState ? onColor : SWITCHER_CONFIG.colors.inactive;
      actionEl.textContent = nextState ? 'ON' : 'OFF';
    },
    'story-strategy': async (_e, actionEl) => {
      const uidKey = actionEl.getAttribute('data-uid') || '';
      const target = storyItemByUid.get(uidKey);
      if (!target || !isValidUid(target.uid)) return;
      await toggleStrategy(target.bookName, target.uid);
    },
  };
}

export function renderGlobalButtonsStories() {
  renderStoryOrSummaryGlobalBtns('story');
}

export function renderGlobalButtonsSummaries() {
  renderStoryOrSummaryGlobalBtns('summary');
}

export async function renderListStories() {
  await renderStoryOrSummaryList('story');
}

export async function renderListSummaries() {
  await renderStoryOrSummaryList('summary');
}
