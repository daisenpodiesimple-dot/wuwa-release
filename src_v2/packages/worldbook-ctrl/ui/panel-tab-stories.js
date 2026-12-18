/**
 * @file panel-tab-stories.js
 * @description 主控制面板「剧情」与「梗概」标签页批量渲染与委托策略/iOS 开关交互
 */

import { isValidUid } from '../../../shared/utils/common.js';
import { escHtml } from '../../../shared/utils/dom.js';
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
import { highlightMatchHtml } from './panel-tab-chars.js';
import {
  ICON_LAMP_BLUE,
  ICON_LAMP_BLUE_AUTO,
  ICON_LAMP_BLUE_TEMP,
  ICON_LAMP_GREEN,
  ICON_LAMP_OFF,
  ICON_LAMP_BLUE_SM,
  ICON_LAMP_BLUE_AUTO_SM,
  ICON_LAMP_BLUE_TEMP_SM,
  ICON_LAMP_GREEN_SM,
} from './icons.js';

let currentKind = 'story';
let storyItemByUid = new Map();

const STRATEGY_LABEL_MAP = {
  manualBlue: { text: '常驻', lamp: ICON_LAMP_BLUE, lampSm: ICON_LAMP_BLUE_SM },
  tempBlue: { text: '临时', lamp: ICON_LAMP_BLUE_TEMP, lampSm: ICON_LAMP_BLUE_TEMP_SM },
  autoBlue: { text: '自动', lamp: ICON_LAMP_BLUE_AUTO, lampSm: ICON_LAMP_BLUE_AUTO_SM },
  green: { text: '触发', lamp: ICON_LAMP_GREEN, lampSm: ICON_LAMP_GREEN_SM },
};

function renderStoryOrSummaryGlobalBtns(kind) {
  const $ = getJQ();
  if (!$) return;
  currentKind = kind;
  const isStory = kind === 'story';
  const onCls = isStory ? 'wb-gbtn-story' : 'wb-gbtn-summary';
  const prefix = isStory ? 'wb-story' : 'wb-summary';

  $('#wb-global-btns').html(
    `<button id='${prefix}-all-on' class='wb-gbtn-lg ${onCls}' data-action='stories-all-on' data-kind='${kind}'>全部开启</button>` +
      `<button id='${prefix}-all-off' class='wb-gbtn-lg wb-gbtn-muted' data-action='stories-all-off' data-kind='${kind}'>全部关闭</button>`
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
    ? '未找到当前模式下的剧情条目'
    : '未找到当前模式下的梗概条目';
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

  const q = String($('#wb-switcher-search').val() || '').trim();
  const parts = [];
  for (const item of visibleItems) {
    const stState = getStoryActivationState(item, scanText, displayText);
    const meta = STRATEGY_LABEL_MAP[stState.mode] || STRATEGY_LABEL_MAP.green;
    const strategyMode = stState.mode || 'green';

    const rawTitle = item.name.replace(/🎬\uFE0F?|✍️/g, '').trim();
    const cleanTitle = highlightMatchHtml(rawTitle, q);
    let nameCls = 'wb-story-name';
    let lampCls = 'wb-story-lamp';
    let lampSvg = meta.lamp;
    if (!item.enabled) {
      nameCls += ' is-disabled';
      lampSvg = ICON_LAMP_OFF;
    } else if (stState.active) {
      nameCls += isStory ? ' is-active' : ' is-active-sum';
    } else {
      lampCls += ' is-standby';
    }

    parts.push(
      `<div class='wb-item-row' data-name='${escHtml(item.name)}'>` +
        `<div class='${nameCls}'><span class='${lampCls}'>${lampSvg}</span><span class='wb-story-title' data-raw-name='${escHtml(rawTitle)}'>${cleanTitle}</span></div>` +
        `<div class='wb-item-actions'>` +
          `<button type='button' class='wb-strategy-btn ${btnPrefix}-strategy' data-action='story-strategy' data-uid='${item.uid}' data-mode='${strategyMode}'>${meta.lampSm}<span>${meta.text}</span></button>` +
          `<button type='button' role='switch' aria-checked='${item.enabled ? 'true' : 'false'}' aria-label='${item.enabled ? '关闭条目' : '开启条目'}' class='wb-toggle-btn ${btnPrefix}-toggle${item.enabled ? ' is-on' : ''}' data-action='story-toggle' data-uid='${item.uid}'></button>` +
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
      await applyChanges(target.bookName, [{ uid: target.uid, enable: nextState }]);
      target.enabled = nextState;
      actionEl.classList.toggle('is-on', nextState);
      actionEl.setAttribute('aria-checked', nextState ? 'true' : 'false');
      actionEl.setAttribute('aria-label', nextState ? '关闭条目' : '开启条目');
      const $ = getJQ();
      if ($) {
        const $row = $(actionEl).closest('.wb-item-row');
        const mode = $row.find('.wb-strategy-btn').attr('data-mode') || 'green';
        const meta = STRATEGY_LABEL_MAP[mode] || STRATEGY_LABEL_MAP.green;
        $row.find('.wb-story-name').toggleClass('is-disabled', !nextState);
        $row
          .find('.wb-story-lamp')
          .toggleClass('is-standby', nextState && mode === 'green')
          .html(nextState ? meta.lamp : ICON_LAMP_OFF);
      }
      uiHooks.updateFooterSummary?.();
    },
    'story-strategy': async (_e, actionEl) => {
      const uidKey = actionEl.getAttribute('data-uid') || '';
      const target = storyItemByUid.get(uidKey);
      if (!target || !isValidUid(target.uid)) return;
      await toggleStrategy(target.bookName, target.uid);
      uiHooks.updateFooterSummary?.();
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
