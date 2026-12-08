/**
 * @file panel-tab-stories.js
 * @description 主控制面板「✍️ 剧情」与「🎬 梗概」标签页渲染与策略/开关交互
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG } from '../data/config.js';
import { getJQ, toast } from '../core/host-env.js';
import { SWITCHER_STATE, currentData, uiHooks } from '../core/state.js';
import {
  matchSimpTradMode,
  getFullContextVar,
  getStoryDisplayText,
  getStoryActivationState,
} from '../core/entry-scanner.js';
import { applyChanges } from '../core/worldbook-ops.js';
import { toggleStrategy } from '../core/blue-strategy-sync.js';

function escSingleAttr(str) {
  return String(str || '').replace(/'/g, '&#39;');
}

function renderStoryOrSummaryGlobalBtns(kind) {
  const $ = getJQ();
  if (!$) return;
  const isStory = kind === 'story';
  const items = isStory ? currentData.stories : currentData.summaries;
  const color = isStory ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.summaryOn;
  const label = isStory ? '剧情' : '梗概';
  const icon = isStory ? '✍️' : '🎬';
  const prefix = isStory ? 'wb-story' : 'wb-summary';

  $('#wb-global-btns').html(`
    <button id='${prefix}-all-on' style='flex:1;background:${color};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>${icon} 全部开启</button>
    <button id='${prefix}-all-off' style='flex:1;background:${SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>⛔ 全部关闭</button>`);

  const mode = SWITCHER_STATE.simpTradMode;
  const visible = items.filter((s) => matchSimpTradMode(s.simpTrad, mode));

  $(`#${prefix}-all-on`).on('click', async () => {
    if (!visible.length) return;
    await applyChanges(
      visible[0].bookName,
      visible.map((s) => ({ uid: s.uid, enable: true }))
    );
    toast('success', `已开启当前模式所有${label}`);
    uiHooks.loadDataAndRender();
  });

  $(`#${prefix}-all-off`).on('click', async () => {
    if (!visible.length) return;
    await applyChanges(
      visible[0].bookName,
      visible.map((s) => ({ uid: s.uid, enable: false }))
    );
    toast('success', `已关闭当前模式所有${label}`);
    uiHooks.loadDataAndRender();
  });
}

async function renderStoryOrSummaryList(kind) {
  const $ = getJQ();
  if (!$) return;
  const $list = $('#wb-switcher-list').empty();
  const isStory = kind === 'story';
  const sourceList = isStory ? currentData.stories : currentData.summaries;
  const emojiTag = isStory ? '✍️' : '🎬️';
  const emptyText = isStory
    ? '未找到当前模式下的剧情条目(需包含✍️)'
    : '未找到当前模式下的梗概条目(需包含🎬️)';
  const onColor = isStory ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.summaryOn;
  const activeNameColor = isStory ? 'white' : '#d6bcfa';
  const btnPrefix = isStory ? 'wb-btn-story' : 'wb-btn-summary';

  const mode = SWITCHER_STATE.simpTradMode;
  const visibleItems = sourceList.filter((s) => matchSimpTradMode(s.simpTrad, mode));
  if (visibleItems.length === 0) {
    $list.html(`<div style='text-align:center;color:#718096;padding:20px;'>${emptyText}</div>`);
    return;
  }

  const scanText = await getFullContextVar();
  const displayText = await getStoryDisplayText();

  visibleItems.forEach((item) => {
    const stState = getStoryActivationState(item, scanText, displayText);
    const strategyBtnText =
      stState.mode === 'manualBlue'
        ? '🔵常驻'
        : stState.mode === 'tempBlue'
          ? '🔷临时'
          : stState.mode === 'autoBlue'
            ? '🔷自动'
            : '🟢触';
    const strategyBtnColor =
      stState.mode === 'manualBlue'
        ? 'rgba(66,153,225,0.2)'
        : stState.mode === 'tempBlue'
          ? 'rgba(56,189,248,0.2)'
          : stState.mode === 'autoBlue'
            ? 'rgba(79,209,224,0.2)'
            : 'rgba(72,187,120,0.2)';
    const strategyBtnTextColor =
      stState.mode === 'manualBlue'
        ? '#63b3ed'
        : stState.mode === 'tempBlue'
          ? '#38bdf8'
          : stState.mode === 'autoBlue'
            ? '#4fd1e0'
            : '#9ae6b4';
    const activeIcon =
      stState.mode === 'manualBlue'
        ? '🔵 '
        : stState.mode === 'autoBlue' || stState.mode === 'tempBlue'
          ? '🔷 '
          : '⚡️ ';

    let displayName = escHtml(item.name.replace(/🎬\uFE0F?|✍️/g, '').trim());
    let nameStyle =
      'font-weight:bold;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:10px;';

    if (!item.enabled) {
      nameStyle += 'color:#718096;';
    } else if (stState.active) {
      displayName = activeIcon + displayName;
      nameStyle += `color:${activeNameColor};`;
    } else {
      nameStyle += 'color:#a0aec0;opacity:0.6;';
    }

    $list.append(`<div class='wb-item-row' data-name='${escSingleAttr(item.name)}' style='display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(255,255,255,0.05);border-radius:6px;border-left:3px solid transparent;'>
      <div style='${nameStyle}'>${displayName}</div>
      <div style='display:flex;align-items:center;gap:5px;'>
        <button class='${btnPrefix}-strategy' data-uid='${item.uid}' style='background:${strategyBtnColor};color:${strategyBtnTextColor};border:1px solid ${strategyBtnTextColor};padding:4px 8px;border-radius:3px;cursor:pointer;font-size:11px;transition:0.2s;'>${strategyBtnText}</button>
        <button class='${btnPrefix}-toggle' data-uid='${item.uid}' style='width:50px;background:${item.enabled ? onColor : SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:5px 10px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>${item.enabled ? 'ON' : 'OFF'}</button>
      </div></div>`);
  });

  $list.find(`.${btnPrefix}-toggle`).on('click', async function handleItemToggle() {
    const uid = $(this).data('uid');
    const target = sourceList.find((s) => s.uid === uid);
    if (!target) return;
    const nextState = !target.enabled;
    await applyChanges(target.bookName, [{ uid: target.uid, enable: nextState }]);
    target.enabled = nextState;
    $(this)
      .css('background', nextState ? onColor : SWITCHER_CONFIG.colors.inactive)
      .text(nextState ? 'ON' : 'OFF');
  });

  $list.find(`.${btnPrefix}-strategy`).on('click', async function handleStrategyClick() {
    const uid = $(this).data('uid');
    const target = sourceList.find((s) => s.uid === uid);
    if (!target) return;
    await toggleStrategy(target.bookName, target.uid);
  });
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
