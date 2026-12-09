import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_BOUNTY_CONFIG, getBountyConfig } from '../packages/terminal/core/bounty-store.js';
import { buildBountyPoolPromptLines } from '../packages/terminal/core/bounty-planner.js';
import { DEFAULT_MOMENTS_CONFIG, normalizeMomentsConfig } from '../packages/terminal/core/moments-helpers.js';
import { buildMomentsUserInput } from '../packages/terminal/data/moments-prompts.js';
import { DEFAULT_FORUM_CONFIG, getForumConfig } from '../packages/terminal/core/forum-store.js';
import { buildForumPlan } from '../packages/terminal/core/forum-planner.js';
import { buildForumUserInput } from '../packages/terminal/data/forum-prompts.js';
import {
  buildRefreshCountSliderHtml,
  bindRefreshCountSlider,
  readRefreshCountFrom,
} from '../packages/terminal/ui/kit/settings-form.js';
import { DisposableStore } from '../shared/utils/dom.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeMockElement(tag, attrs = {}) {
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    value: attrs.value ?? '',
    min: attrs.min ?? '',
    max: attrs.max ?? '',
    step: attrs.step ?? '1',
    attrs: { ...attrs },
    children: [],
    parentElement: null,
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = v; },
    },
    getAttribute(k) { return this.attrs[k] ?? null; },
    contains(child) {
      if (child === this) return true;
      return this.children.some((c) => c.contains?.(child));
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === '[data-refresh-step]' && cur.attrs['data-refresh-step']) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (arr) listeners.set(type, arr.filter((x) => x !== fn));
    },
    dispatch(type, ev = {}) {
      const payload = { type, target: ev.target || this, stopPropagation() {}, ...ev };
      (listeners.get(type) || []).slice().forEach((fn) => fn(payload));
    },
    querySelector(sel) {
      const match = (node) => {
        if (sel === '[data-refresh-count-box="1"]') return node.attrs['data-refresh-count-box'] === '1';
        if (sel === '[data-refresh-count-range="1"]') return node.attrs['data-refresh-count-range'] === '1';
        if (sel === '[data-refresh-count-num="1"]') return node.attrs['data-refresh-count-num'] === '1';
        return false;
      };
      for (const c of this.children) {
        if (match(c)) return c;
        const hit = c.querySelector?.(sel);
        if (hit) return hit;
      }
      return null;
    },
  };
  return el;
}

test('委托/动态/论坛默认单次刷新数量均为 4，范围放宽至 1~6 且保留已有本地配置', () => {
  assert.equal(DEFAULT_BOUNTY_CONFIG.bounties_per_refresh, 4);
  assert.equal(DEFAULT_MOMENTS_CONFIG.posts_per_refresh, 4);
  assert.equal(DEFAULT_FORUM_CONFIG.posts_per_refresh, 4);

  // 未配置时走默认 4；已有本地配置（如 3 / 5 / 1 / 6）完整保留
  assert.equal(normalizeMomentsConfig({}).posts_per_refresh, 4);
  assert.equal(normalizeMomentsConfig({ posts_per_refresh: 3 }).posts_per_refresh, 3);
  assert.equal(normalizeMomentsConfig({ posts_per_refresh: 6 }).posts_per_refresh, 6);
  assert.equal(normalizeMomentsConfig({ posts_per_refresh: 1 }).posts_per_refresh, 1);
  assert.equal(normalizeMomentsConfig({ posts_per_refresh: 9 }).posts_per_refresh, 6);
  assert.equal(normalizeMomentsConfig({ posts_per_refresh: 0 }).posts_per_refresh, 1);

  // 全局变量模拟保留玩家原有本地设定
  const prevGetVars = globalThis.getVariables;
  try {
    globalThis.getVariables = () => ({
      fx_global_config: {
        bounty: { bounties_per_refresh: 3 },
        forum: { posts_per_refresh: 2 },
      },
    });
    assert.equal(getBountyConfig().bounties_per_refresh, 3, '玩家已保存的委托数不应被新默认值覆盖');
    assert.equal(getForumConfig().posts_per_refresh, 2, '玩家已保存的论坛数不应被新默认值覆盖');

    globalThis.getVariables = () => ({
      fx_global_config: {
        bounty: { bounties_per_refresh: 6 },
        forum: { posts_per_refresh: 6 },
      },
    });
    assert.equal(getBountyConfig().bounties_per_refresh, 6);
    assert.equal(getForumConfig().posts_per_refresh, 6);
  } finally {
    if (prevGetVars === undefined) delete globalThis.getVariables;
    else globalThis.getVariables = prevGetVars;
  }
});

test('公共单次数量滑块组件：HTML 渲染、滑块拖动、数字输入与步进按钮联动且正确钳制 1~6', () => {
  const html = buildRefreshCountSliderHtml({
    id: 'fx-test-ref', label: '本次刷新动态数', min: 1, max: 6, value: 4,
  });
  assert.doesNotMatch(html, /fx-refresh-count-unit/);
  assert.match(html, /class="fx-set-slider"/);
  assert.match(html, /min="1" max="6"/);
  assert.match(html, /value="4"/);
  assert.match(html, /data-no-swipe="1"/);

  const box = makeMockElement('div', { 'data-refresh-count-box': '1' });
  const rangeEl = makeMockElement('input', { 'data-refresh-count-range': '1', min: '1', max: '6', value: '4' });
  const numEl = makeMockElement('input', { 'data-refresh-count-num': '1', min: '1', max: '6', value: '4' });
  const upBtn = makeMockElement('button', { 'data-refresh-step': '1' });
  const dnBtn = makeMockElement('button', { 'data-refresh-step': '-1' });
  [rangeEl, numEl, upBtn, dnBtn].forEach((c) => { c.parentElement = box; box.children.push(c); });

  const store = new DisposableStore();
  const handle = bindRefreshCountSlider(box, { min: 1, max: 6, defaultValue: 4, disposables: store });
  assert.equal(handle.getValue(), 4);
  assert.equal(rangeEl.style.props['--fill'], '60%');

  rangeEl.value = '6';
  rangeEl.dispatch('input');
  assert.equal(numEl.value, '6');
  assert.equal(readRefreshCountFrom(box, { min: 1, max: 6, fallback: 4 }), 6);
  assert.equal(rangeEl.style.props['--fill'], '100%');

  // 继续点增加被钳制在 6
  box.dispatch('click', { target: upBtn });
  assert.equal(handle.getValue(), 6);

  // 点减少变为 5
  box.dispatch('click', { target: dnBtn });
  assert.equal(handle.getValue(), 5);
  assert.equal(rangeEl.value, '5');

  // 输入非法超限值被钳制在 1
  numEl.value = '-3';
  numEl.dispatch('change');
  assert.equal(handle.getValue(), 1);
  assert.equal(rangeEl.style.props['--fill'], '0%');

  store.dispose();
});

test('单次覆盖数量透传至动态/论坛/委托提示词且不修改设置值', () => {
  const prevGetVars = globalThis.getVariables;
  try {
    globalThis.getVariables = () => ({
      fx_global_config: {
        moments: { posts_per_refresh: 2 },
        forum: { posts_per_refresh: 2 },
      },
    });
    const momPlan = {
      mode: 'feed',
      worldCtx: { time: '10:00', place: '今州城', weather: '晴', together: [], events: [] },
      posts: [],
    };
    const participants = ['秧秧', '炽霞', '今汐', '忌炎', '长离', '折枝'];
    const momPrompt = buildMomentsUserInput(momPlan, '', participants, participants, { postsPerRefresh: 6 });
    assert.match(momPrompt, /最多 6 条（建议 6 条/);

    const frmPlan = buildForumPlan('feed', { forumFilter: 'huanglong', count: 6 });
    assert.equal(frmPlan.requestedCount, 6);
    const frmPrompt = buildForumUserInput(
      { ...frmPlan, targetForumIds: ['huanglong'] },
      '',
      ['秧秧'],
      ['今州城']
    );
    assert.match(frmPrompt, /生成 6 篇新帖子/);
    assert.equal(getForumConfig().posts_per_refresh, 2, '单次指定 6 篇不应修改已保存的论坛设置');

    const btySinglePrompt = buildBountyPoolPromptLines({ contacts: ['秧秧'], unknowns: [], allowFutureSpoiler: false }, 1);
    assert.match(btySinglePrompt, /本批 1 条委托/);
    assert.doesNotMatch(btySinglePrompt, /保留至少 1~2 条/);
  } finally {
    if (prevGetVars === undefined) delete globalThis.getVariables;
    else globalThis.getVariables = prevGetVars;
  }
});

test('右下角刷新按钮旋转回归：CSS 优先级、论坛清理 is-spin-once、委托入队后触发渲染', () => {
  const kitCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/kit-shared.css'), 'utf8');
  const onceIdx = kitCss.indexOf('.fx-fab-btn.is-spin-once');
  const spinIdx = kitCss.indexOf('.fx-fab-btn.is-spinning svg');
  assert.ok(onceIdx > 0 && spinIdx > onceIdx, 'is-spin-once 必须声明在 is-spinning 之前，防止覆盖持续旋转动画');
  assert.match(kitCss, /\.fx-fab-btn\.is-spin-once:not\(\.is-spinning\)\s+svg/);

  const bountyEngineSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/core/bounty-engine.js'), 'utf8');
  const enqIdx = bountyEngineSrc.indexOf("type: 'bounty'");
  const renderAfterEnq = bountyEngineSrc.indexOf('uiHooks.renderBountyView?.()', enqIdx);
  assert.ok(enqIdx > 0 && renderAfterEnq > enqIdx, '委托刷新必须在 enqueueTask 之后调用 renderBountyView 才能同步 is-spinning');

  const bountyTpl = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/bounty-view.html'), 'utf8');
  assert.match(bountyTpl, /id="fx-bty-refresh-sheet"/);
  assert.match(bountyTpl, /id="fx-bty-refresh-confirm"/);

  const forumComposeSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/forum-compose-ui.js'), 'utf8');
  assert.match(forumComposeSrc, /removeClass\('is-spin-once'\)\.addClass\('is-spinning'\)/);
  assert.match(forumComposeSrc, /addEventListener\?\.\('animationend'/);
});
