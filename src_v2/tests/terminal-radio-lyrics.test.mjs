import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createNowPlayingLyrics } from '../packages/terminal/ui/radio-now-playing-lyrics.js';
import { createRadioNowPlayingUI } from '../packages/terminal/ui/radio-now-playing-ui.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const readUiFile = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');

function createMiniDom() {
  class MiniEl {
    constructor(tag = 'div', attrs = {}, parent = null) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.id = '';
      this._cls = new Set();
      this._attrs = new Map();
      this.dataset = {};
      this.children = [];
      this.parentNode = null;
      this._listeners = [];
      this._html = '';
      this.textContent = '';
      this.scrollTop = 0;
      this.scrollHeight = 1200;
      this.clientHeight = 535;
      this.offsetTop = 0;
      this.disabled = false;
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
      };
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)),
        remove: (...cs) => cs.forEach((c) => c && this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined
          ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true))
          : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      if (parent) parent.appendChild(this);
    }
    get parentElement() { return this.parentNode; }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get innerHTML() { return this._html; }
    set innerHTML(html) {
      this._html = String(html || '');
      this.children = [];
      if (this._html.includes('lyric-countdown')) {
        const cd = new MiniEl('div', { class: 'lyric-countdown' }, this);
        cd.offsetTop = 4;
        for (let i = 0; i < 3; i++) new MiniEl('span', {}, cd);
      }
      const re = /<div class="lyric-line([^"]*)" data-index="(\d+)" data-dist="([^"]*)">/g;
      let m;
      let y = 40;
      while ((m = re.exec(this._html)) !== null) {
        const lineEl = new MiniEl('div', {
          class: `lyric-line${m[1]}`,
          'data-index': m[2],
          'data-dist': m[3],
        }, this);
        lineEl.offsetTop = y;
        y += 108;
      }
    }
    setAttribute(k, v) {
      const sv = String(v);
      this._attrs.set(k, sv);
      if (k === 'id') this.id = sv;
      else if (k === 'class') this.className = sv;
      else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = sv;
      }
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (k === 'class') return this.className || null;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (this.dataset[camel] !== undefined) return this.dataset[camel];
      }
      return this._attrs.get(k) ?? null;
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      const prevIdx = this.children.indexOf(child);
      if (prevIdx >= 0) this.children.splice(prevIdx, 1);
      const refIdx = this.children.indexOf(ref);
      child.parentNode = this;
      if (refIdx >= 0) this.children.splice(refIdx, 0, child);
      else this.children.push(child);
      return child;
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentNode) {
        if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
        if (sel.startsWith('.') && cur.classList.contains(sel.slice(1))) return cur;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const match = (n) => {
        if (sel.startsWith('#')) return n.id === sel.slice(1);
        if (sel.startsWith('.')) return n.classList.contains(sel.slice(1));
        return n.tagName === sel.toUpperCase();
      };
      const walk = (n) => {
        for (const c of n.children) {
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) { this._listeners.push({ type, fn }); }
    removeEventListener(type, fn) { this._listeners = this._listeners.filter((x) => !(x.type === type && x.fn === fn)); }
    dispatch(type, extra = {}) {
      const ev = { type, target: this, preventDefault() {}, stopPropagation() {}, ...extra };
      for (const h of [...this._listeners]) if (h.type === type) h.fn(ev);
    }
  }
  const doc = {
    body: new MiniEl('body'),
    getElementById(id) { return this.body.querySelector(`#${id}`); },
    querySelector(sel) { return this.body.querySelector(sel); },
    addEventListener() {},
    removeEventListener() {},
  };
  return { MiniEl, doc };
}

test('radio-now-playing.css 符合 Apple Music 容器查询、放大字号、景深模糊与关闭按钮防遮挡规范', () => {
  const css = readUiFile('styles/radio-now-playing.css');
  const lyricsJs = readUiFile('radio-now-playing-lyrics.js');
  const uiJs = readUiFile('radio-now-playing-ui.js');

  // 1. 行数与零内联事件铁律
  for (const [name, src] of [
    ['radio-now-playing.css', css],
    ['radio-now-playing-lyrics.js', lyricsJs],
    ['radio-now-playing-ui.js', uiJs],
  ]) {
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 420, `${name} 行数 ${lines} 超出 420 行预算`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|keydown|mousedown)\s*=/i, `${name} 禁止内联事件`);
  }

  // 2. Container Query 与零 vw 残留
  assert.match(css, /container-type:\s*inline-size;/);
  assert.match(css, /container-name:\s*np-sheet;/);
  assert.match(css, /--np-pad-x:\s*24px;/);
  assert.doesNotMatch(css, /\b\d+(?:\.\d+)?vw\b/, 'radio-now-playing.css 不应残留视口 vw 单位');

  // 3. Phone / Narrow 放大排版与紧凑顶栏
  assert.match(css, /\.np-compact-header[\s\S]*?gap:\s*12px;[\s\S]*?height:\s*58px;/);
  assert.match(css, /\.np-compact-cover\s*\{[\s\S]*?width:\s*54px;\s*height:\s*54px;\s*border-radius:\s*10px;/);
  assert.match(css, /\.lyric-line\s*\{[^}]*margin:\s*0 -12px;\s*padding:\s*18px 12px;\s*border-radius:\s*16px;/);
  assert.match(css, /\.lyric-line-inner\s*\{[\s\S]*?font-size:\s*clamp\(30px,\s*8\.3cqw,\s*35px\);[\s\S]*?font-weight:\s*800;[\s\S]*?line-height:\s*1\.22;[\s\S]*?letter-spacing:\s*-0\.02em;[\s\S]*?text-wrap:\s*pretty;/);
  assert.match(css, /\.lyric-sub\s*\{[^}]*font-size:\s*clamp\(16px,\s*4\.3cqw,\s*18\.5px\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.38;/);
  assert.match(css, /padding:\s*var\(--lyrics-pad-top,\s*40px\)\s*var\(--np-pad-x,\s*24px\)\s*var\(--lyrics-pad-bot,\s*240px\);/);

  // 4. 宽屏 PC 横排双栏容器断点（>= 680px）与顶部横条
  assert.match(css, /\.np-grabber-zone\s*\{[\s\S]*?position:\s*absolute;/);
  assert.match(css, /@container\s+np-sheet\s*\(min-width:\s*680px\)\s*\{[\s\S]*?--np-pad-x:\s*36px;[\s\S]*?grid-template-columns:\s*minmax\(320px,\s*clamp\(320px,\s*42cqw,\s*380px\)\)\s*minmax\(0,\s*1fr\);[\s\S]*?font-size:\s*clamp\(28px,\s*3\.6cqw,\s*38px\);[\s\S]*?max-width:\s*680px;[\s\S]*?font-size:\s*clamp\(15\.5px,\s*1\.9cqw,\s*19px\);/);
  const radioHtml = readUiFile('templates/radio-view.html');
  assert.match(radioHtml, /id="npGrabberZone"[^>]*aria-label="收起播放器"/);

  // 5. 渐进景深模糊梯度、浏览/悬停清除与 prefers-reduced-motion 降级
  assert.match(css, /filter:\s*blur\(var\(--lyric-blur,\s*3\.2px\)\);/);
  assert.match(css, /\[data-dist="0"\][\s\S]*?--lyric-blur:\s*0px;[\s\S]*?text-shadow:\s*0 2px 18px rgba\(255,\s*255,\s*255,\s*0\.22\)(?:\s*!important)?;/);
  assert.match(css, /\[data-dist="1"\][^{]*\{[^}]*--lyric-alpha:\s*0\.42;[^}]*--lyric-blur:\s*1\.1px;/);
  assert.match(css, /\[data-dist="-1"\][^{]*\{[^}]*--lyric-alpha:\s*0\.32;[^}]*--lyric-blur:\s*1\.4px;/);
  assert.match(css, /\[data-dist="2"\][^{]*\{[^}]*--lyric-alpha:\s*0\.24;[^}]*--lyric-blur:\s*2\.0px;/);
  assert.match(css, /\[data-dist="3"\][^{]*\{[^}]*--lyric-alpha:\s*0\.16;[^}]*--lyric-blur:\s*2\.6px;/);
  assert.match(css, /\[data-dist="past"\][^{]*\{[^}]*--lyric-alpha:\s*0\.10;[^}]*--lyric-blur:\s*3\.2px;/);
  assert.match(css, /\.np-lyrics-scroll\.user-browsing\s+\.lyric-line-inner[\s\S]*?\.lyric-line:hover\s+\.lyric-line-inner\s*\{\s*--lyric-blur:\s*0px !important;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?--lyric-blur:\s*0px !important;/);

  // 6. 顶栏状态栏关闭按钮防遮挡（并彻底退役旧版 #fx-phone-exit）
  assert.match(css, /#fx-main-panel\[data-radio-np-open="true"\]\s+#fx-float-close-btn/);
  assert.match(css, /#fx-main-panel\[data-radio-np-open="true"\]\s+#fx-ios-home-close-btn/);
  assert.doesNotMatch(css, /#fx-phone-exit/);
});

test('radio-now-playing-lyrics: data-dist 邻域精确分配、~27% 焦点滚位与 user-browsing 状态切换', async () => {
  const prevWin = globalThis.window;
  const rafQueue = [];
  globalThis.window = {
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
  };

  try {
    const { MiniEl } = createMiniDom();
    const sheetEl = new MiniEl('div', { class: 'now-playing-sheet open mode-lyrics' });
    const stageEl = new MiniEl('div', { class: 'np-lyrics-stage' }, sheetEl);
    stageEl.clientHeight = 535;
    const scrollEl = new MiniEl('div', { class: 'np-lyrics-scroll' }, stageEl);
    scrollEl.clientHeight = 535;
    scrollEl.scrollHeight = 1600;

    const sampleLines = Array.from({ length: 10 }, (_, i) => ({
      time: i * 10,
      text: `第 ${i + 1} 句歌词`,
      subText: `Translation ${i + 1}`,
    }));
    const audio = { isPlaying: true, audio: { currentTime: 40 }, seekSeconds() {}, play() {} };
    const lyricsMgr = {
      loadTrackLyrics: async () => sampleLines,
      findActiveIndex: (list, t) => {
        let idx = -1;
        for (let i = 0; i < list.length; i++) if (t >= list[i].time) idx = i;
        return idx;
      },
      findVocalCountdown: () => null,
    };

    const ctrl = createNowPlayingLyrics({ sheetEl, scrollEl, fullcoverPillEl: null, audio, lyricsMgr, islandUI: null });
    await ctrl.loadForTrack({ id: 't1', hasLyrics: true, lyrics: 'lrc' });

    const lineEls = scrollEl.querySelectorAll('.lyric-line');
    assert.equal(lineEls.length, 10);
    // 初始加载跳至第 4 行（t=40s）：完整覆盖 past / -1 / 0 / 1 / 2 / 3 / far
    assert.deepEqual(
      lineEls.map((el) => el.dataset.dist),
      ['past', 'past', 'past', '-1', '0', '1', '2', '3', 'far', 'far'],
    );
    assert.equal(scrollEl.style.getPropertyValue('--lyrics-pad-top'), '40px');

    // 验证焦点滚位：stageTop(96) + (offsetTop - scrollTop) + linePadTop(18) 在 852px 屏上应落在 25%–30% (~26.5%)
    const focalInStage = lineEls[4].offsetTop - scrollEl.scrollTop;
    const focalPct = ((96 + focalInStage + 18) / 852) * 100;
    assert.ok(focalPct >= 25 && focalPct <= 30, `焦点位置 ${focalPct.toFixed(2)}% 应位于 25%–30% 区间`);

    // 顺序推进至第 5 行：O(1) 增量更新
    ctrl.updateByTime(50, false);
    assert.deepEqual(
      lineEls.map((el) => el.dataset.dist),
      ['past', 'past', 'past', 'past', '-1', '0', '1', '2', '3', 'far'],
    );

    // 反向跳回第 1 行：原本 past 的后续行应准确恢复为 far
    ctrl.updateByTime(10, true);
    assert.deepEqual(
      lineEls.map((el) => el.dataset.dist),
      ['-1', '0', '1', '2', '3', 'far', 'far', 'far', 'far', 'far'],
    );

    // 滚轮手动浏览应立即添加 .user-browsing（解除模糊），重置浏览后清除
    assert.equal(scrollEl.classList.contains('user-browsing'), false);
    scrollEl.dispatch('wheel', { deltaY: 36 });
    assert.equal(ctrl.isUserBrowsing(), true);
    assert.equal(scrollEl.classList.contains('user-browsing'), true);
    ctrl.resetBrowse(false);
    assert.equal(ctrl.isUserBrowsing(), false);
    assert.equal(scrollEl.classList.contains('user-browsing'), false);

    ctrl.destroy();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test('radio-now-playing-ui: 展开/关闭/销毁播放页准确切换 panel.dataset.radioNpOpen 防遮挡', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const { MiniEl, doc } = createMiniDom();
  const rafQueue = [];
  globalThis.document = doc;
  globalThis.window = {
    document: doc,
    parent: null,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window.parent = globalThis.window;

  try {
    const panelEl = new MiniEl('div', { id: 'fx-main-panel' }, doc.body);
    const viewEl = new MiniEl('section', { id: 'fx-view-radio' }, panelEl);
    const appEl = new MiniEl('div', { id: 'appleMusicApp' }, viewEl);
    const sheetEl = new MiniEl('div', { id: 'nowPlayingSheet', class: 'now-playing-sheet' }, appEl);
    const grabberEl = new MiniEl('button', { id: 'npGrabberZone', class: 'np-grabber-zone', 'aria-label': '收起播放器' }, sheetEl);

    let scrollCalls = 0;
    const lyricsUI = {
      resetBrowse() {},
      updateByTime() {},
      scrollToCurrent() { scrollCalls += 1; },
      syncNow() {},
      refreshInteractiveTimer() {},
      isUserBrowsing: () => false,
      resetInteractive() {},
    };
    const morph = {
      animateOpen({ onComplete } = {}) { sheetEl.classList.add('open'); onComplete?.(); },
      animateClose({ onComplete } = {}) { sheetEl.classList.remove('open'); onComplete?.(); },
      runCoverCompactFlip(_a, _b, fn) { fn?.(); },
      destroy() {},
    };
    const audio = {
      isPlaying: false,
      bufferedRatio: 0,
      audio: { currentTime: 0, duration: 120 },
      getVolume: () => 0.85,
      setVolume() {},
      getCurrentTrack: () => ({ id: 't1', title: '潮声', hasLyrics: true, lyrics: 'lrc' }),
    };
    const uiKit = { ICONS: { starFilled: '' }, setMarqueeText() {}, setPlayBtn() {}, setStarBtn() {}, triggerBloom() {} };
    const utils = { resolveAssetUrl: (s) => s, formatTime: () => '0:00', formatRemaining: () => '-2:00', getSyncBlurredBg: () => '', getBlurredBg() {} };

    const npUI = createRadioNowPlayingUI({ viewEl, appEl, sheetEl, audio, lyricsUI, morph, utils, uiKit });
    npUI.onLyricsLoaded({ track: { id: 't1' }, lines: [{ time: 0, text: '你好' }] });

    assert.equal(panelEl.dataset.radioNpOpen, undefined);
    npUI.open('lyrics', { animate: false });
    assert.equal(panelEl.dataset.radioNpOpen, 'true', '展开 Now Playing 时必须设置 panel.dataset.radioNpOpen = "true"');
    assert.ok(scrollCalls >= 1, '展开歌词模式应触发焦点定位');

    npUI.close({ animate: false });
    assert.equal('radioNpOpen' in panelEl.dataset, false, '关闭 Now Playing 时必须删除 panel.dataset.radioNpOpen');

    // 点击顶部横条 #npGrabberZone 必须收起 Now Playing
    npUI.open('cover', { animate: false });
    assert.equal(panelEl.dataset.radioNpOpen, 'true');
    if (performance.now() <= 260) await new Promise(resolve => setTimeout(resolve, 261));
    grabberEl.dispatch('click');
    assert.equal('radioNpOpen' in panelEl.dataset, false, '点击 #npGrabberZone 后必须关闭 Now Playing 并清理 radioNpOpen');
    assert.equal(npUI.isOpen(), false);

    // 展开状态下直接 destroy（卸载清理）也必须删除 dataset.radioNpOpen
    npUI.open('cover', { animate: false });
    assert.equal(panelEl.dataset.radioNpOpen, 'true');
    npUI.destroy();
    assert.equal('radioNpOpen' in panelEl.dataset, false, 'destroy 卸载时必须清理 panel.dataset.radioNpOpen');
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('Now Playing 播放页常态贴合面板圆角零缝隙，各窗口模式同步 --fx-radius-panel', () => {
  const npCss = readUiFile('styles/radio-now-playing.css');
  const deskCss = readUiFile('styles/desktop-chat.css');
  const mobCss = readUiFile('styles/mobile-home.css');
  const iosCss = readUiFile('styles/ios-home.css');

  assert.match(npCss, /\.now-playing-sheet\s*\{[\s\S]*?border-radius:\s*0;\s*overflow:\s*clip;/);
  assert.match(npCss, /\.now-playing-sheet\.is-dragging\s*\{\s*border-radius:\s*var\(--phone-radius\)\s+var\(--phone-radius\)\s+0\s+0;\s*\}/);
  assert.match(mobCss, /\.fx-screen #fx-main-panel\s*\{[\s\S]*?--fx-radius-panel:\s*0px;\s*border-radius:\s*0;/);
  assert.match(mobCss, /#fx-main-panel\.fx-mobile-float:not\(\.fx-desktop\)\s*\{[\s\S]*?--fx-radius-panel:\s*20px;\s*border-radius:\s*20px;/);
  assert.match(deskCss, /#fx-main-panel\.fx-pc-classic\s*\{[\s\S]*?--fx-radius-panel:\s*12px;\s*border-radius:\s*12px;/);
  assert.match(deskCss, /#fx-main-panel\.fx-pc-wide:not\(\.fx-pc-classic\):not\(\.fx-split\)\s*\{[\s\S]*?--fx-radius-panel:\s*20px;\s*border-radius:\s*20px;/);
  assert.match(deskCss, /#fx-main-panel\.fx-desktop\[data-pc-companion="float"\]\s*\{[\s\S]*?--fx-radius-panel:\s*22px;\s*border-radius:\s*22px;/);
  assert.match(iosCss, /--fx-radius-panel:\s*28px;\s*border-radius:\s*28px;/);
});

test('歌词顶部演职员表存在时，前奏三点倒计时采用流式空间展开/收起占位并就近预显首句歌词，且不误触普通行间', async () => {
  const npCss = readUiFile('styles/radio-now-playing.css');
  const helperJs = readUiFile('radio-lyrics-helpers.js');
  assert.match(npCss, /\.lyric-countdown\s*\{[\s\S]*?position:\s*relative;\s*height:\s*0;\s*margin:\s*0;\s*padding:\s*0;\s*overflow:\s*hidden;/);
  assert.match(npCss, /\.lyric-countdown\.active\s*\{[\s\S]*?height:\s*48px;\s*margin:\s*6px 0;/);
  assert.match(npCss, /\.lyric-countdown\s*\{[\s\S]*?transition:\s*height 0\.34s/);
  assert.match(helperJs, /void countdownEl\.offsetHeight;/);
  assert.match(helperJs, /export function applyActiveLineDistances\(lineEls, prevIdx, nextIdx, markedDistIndices, focusIdx = -1\)/);

  const { createLyricsManager } = await import('../packages/terminal/core/radio-lyrics.js');
  const mgr = createLyricsManager({ useIdb: false });
  const lines = [
    { time: 0, text: '作曲 Composer: Gokou', isCredit: true },
    { time: 0, text: '出品 Produced by: 鸣潮先约电台', isCredit: true },
    { time: 18, text: 'The home I knew', isCredit: false },
    { time: 28, text: 'now towers tall with light', isCredit: false },
    { time: 37, text: 'Just let them fall', isCredit: false },
    { time: 56, text: 'Your love never fades', isCredit: false },
  ];
  // 1) 前奏阶段指向首句正式歌词（idx=2，跳过演职员表）
  const introCd = mgr.findVocalCountdown(lines, 9);
  assert.equal(introCd?.targetIdx, 2);
  // 2) 正常慢歌行间（10s / 9s）绝不误弹三点倒计时
  assert.equal(mgr.findVocalCountdown(lines, 24), null);
  assert.equal(mgr.findVocalCountdown(lines, 34), null);
  // 3) 真正长间奏（19s）先等前句唱完（<41.8s 不弹），中后段平滑弹出指向 idx=5
  assert.equal(mgr.findVocalCountdown(lines, 40), null);
  const interludeCd = mgr.findVocalCountdown(lines, 46);
  assert.equal(interludeCd?.targetIdx, 5);
});
