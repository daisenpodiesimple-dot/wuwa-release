/**
 * @file plot-preview-mocks.mjs
 * @description 「漂泊行迹」独立交互预览器的 Mock MVU 剧本、世界书梗概数据与宿主模拟界面样式/HTML
 */

export const PREVIEW_OUTER_CSS = `
:root { color-scheme: dark; font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; width: 100%; height: 100dvh; overflow: hidden; background: #070b12; color: #ece6db; display: flex; flex-direction: column; }
.pv-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; background: #101824; border-bottom: 1px solid rgba(212, 182, 118, 0.35); z-index: 100; }
.pv-bar.is-collapsed .pv-controls { display: none; }
.pv-brand { font-weight: 700; font-size: 13px; color: #f0d49c; margin-right: 4px; white-space: nowrap; }
.pv-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; flex: 1; }
.pv-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; padding-right: 8px; border-right: 1px solid rgba(255,255,255,0.12); }
.pv-group:last-child { border-right: 0; padding-right: 0; }
.pv-btn { appearance: none; background: rgba(255,255,255,0.06); color: #dbe3eb; border: 1px solid rgba(255,255,255,0.16); border-radius: 5px; padding: 4px 8px; font-size: 12px; line-height: 1.3; cursor: pointer; }
.pv-btn:hover { background: rgba(240, 212, 156, 0.16); border-color: rgba(240, 212, 156, 0.5); }
.pv-btn.is-active { background: #e9cc94; color: #1c211f; border-color: #fde3ad; font-weight: 600; }
.pv-btn.is-danger { background: rgba(239, 68, 68, 0.22); border-color: rgba(248, 113, 113, 0.65); color: #fecaca; }
.pv-badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(34, 197, 94, 0.16); border: 1px solid rgba(74, 222, 128, 0.4); color: #86efac; white-space: nowrap; }
.pv-badge.is-err { background: rgba(239, 68, 68, 0.2); border-color: rgba(248, 113, 113, 0.5); color: #fecaca; }
.pv-badge.is-blue { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); color: #bae6fd; }
.pv-badge.is-gold { background: rgba(234, 179, 8, 0.16); border-color: rgba(234, 179, 8, 0.45); color: #fde68a; }
.pv-main { flex: 1; min-height: 0; display: flex; position: relative; overflow: hidden; }
.pv-canvas { flex: 1; min-width: 0; display: grid; place-items: center; background: radial-gradient(circle at center, #111b28, #060a10); overflow: auto; }
.pv-frame { width: 100%; height: 100%; border: 0; background: #0a111b; transition: width 0.2s ease, height 0.2s ease; }
.pv-canvas[data-vp="mobile"] .pv-frame { width: 390px; height: min(844px, calc(100% - 20px)); border-radius: 22px; border: 2px solid rgba(212, 182, 118, 0.45); box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72); }
.pv-canvas[data-vp="narrow"] .pv-frame { width: 375px; height: min(667px, calc(100% - 20px)); border-radius: 20px; border: 2px solid rgba(212, 182, 118, 0.45); box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72); }
.pv-canvas[data-vp="landscape"] .pv-frame { width: min(667px, calc(100% - 20px)); height: min(375px, calc(100% - 20px)); border-radius: 16px; border: 2px solid rgba(212, 182, 118, 0.45); box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72); }
.pv-inspector { width: min(390px, 90vw); flex: none; background: #0d141f; border-left: 1px solid rgba(212, 182, 118, 0.3); display: flex; flex-direction: column; overflow: hidden; }
.pv-inspector[hidden] { display: none; }
.pv-insp-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.1); font-size: 12px; color: #f0d49c; }
.pv-insp-body { flex: 1; overflow: auto; padding: 10px; font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; color: #cbd5e1; margin: 0; }
`;

export const PREVIEW_HOST_CSS = `
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; background: #091019; color: #e7e0d3; font-family: "Noto Sans SC", sans-serif; display: flex; flex-direction: column; padding: 12px; gap: 10px; }
.host-shell { width: min(880px, 100%); margin: auto; display: grid; gap: 10px; }
.host-panel { padding: 12px 14px; border: 1px solid rgba(212, 182, 118, 0.32); border-radius: 10px; background: #111a24; display: grid; gap: 8px; }
.host-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: #f0d49c; font-weight: 600; }
.host-entry-bar { display: flex; flex-wrap: wrap; gap: 8px; }
button { padding: 8px 12px; border-radius: 6px; border: 1px solid rgba(212, 182, 118, 0.45); background: #1b2833; color: #f4ebd9; cursor: pointer; font-size: 13px; min-height: 38px; }
button:hover { border-color: #f0d49c; background: #233341; }
button.is-primary { background: #e9cc94; color: #1c211f; border-color: #fde3ad; font-weight: 600; }
.host-wb-monitor-badge { font-size: 12px; padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(74, 222, 128, 0.4); background: rgba(22, 101, 52, 0.25); color: #86efac; }
.host-wb-monitor-badge.is-blue { border-color: rgba(56, 189, 248, 0.55); background: rgba(14, 116, 144, 0.28); color: #bae6fd; }
.host-wb-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px; max-height: 185px; overflow-y: auto; padding-right: 4px; }
.host-wb-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); font-size: 12px; }
.host-wb-item.is-temp-blue { border-color: rgba(56, 189, 248, 0.55); background: rgba(56, 189, 248, 0.12); color: #e0f2fe; }
.host-wb-lamp { flex: none; font-size: 11px; padding: 1px 6px; border-radius: 999px; background: rgba(34, 197, 94, 0.18); color: #86efac; }
.host-wb-item.is-temp-blue .host-wb-lamp { background: rgba(56, 189, 248, 0.24); color: #bae6fd; }
.host-chat-dock textarea { width: 100%; min-height: 92px; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(190, 201, 208, 0.35); background: #182530; color: #f4f1ea; font: inherit; font-size: 13px; line-height: 1.5; resize: vertical; }
.host-chat-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.host-chat-btns { display: inline-flex; gap: 8px; }
.host-toast { font-size: 12px; color: #f0d49c; min-height: 18px; }
`;

export function buildPreviewSummaryEntries() {
  const names = [
    '🎬️1.0🐉：但觉今州胜旧州',
    '🎬️1.1🐉：往岁乘霄醒惊蛰',
    '🎬️1.2🐉：天上月华人如愿',
    '🎬️1.3🌊：行至海岸尽头',
    '🎬️2.0🏛️：致缄默以欢歌',
    '🎬️2.1🏛️：[支线]叶落无声_老人“鱼”海',
    '🎬️2.2🏛️：圣者，忤逆者，告死者',
    '🎬️2.3🏛️：[支线]唯你的长夏永不凋落',
    '🎬️2.4⚔️：荣耀暗面',
    '🎬️2.5🧛‍♂️：捕梦于神秘园中',
    '🎬️2.6⚔️：灼我以烈阳_今夜，注定属于月亮',
    '🎬️2.7🏛️：暗潮将映的黎明',
    '🎬️2.8🌸：曙光停摆于荒地之上',
    '🎬️3.0🏫：冰原下的星炬_致第二次日出',
    '🎬️3.1🏫：远航星_日落之处',
    '🎬️3.2🏫：影下不落的黄金_影面颠倒的兔影',
    '🎬️3.3上🏫：昨夜群星_春风祝颂你的旅途 (P1-P4)',
    '🎬️3.3下🏫：在熔解的夜空下 (P5-P7)',
    '🎬️3.4上🌙：[支线](简)_边缘幻梦',
    '🎬️3.4上🌙：[支线](繁)_邊緣幻夢',
    '🎬️3.4下🏫：我们选择天空 (P4-P5)',
    '🎬️3.5🦊：遗音扶剑，荡梦而歌',
    '🎬️3.6🦊：烟云幽远心剑鸣',
    '🎬️3.7🦊：梦枢心相由心生_璇心如月寄尘情',
    '🎬️3.8🗽：予以明日的花束',
  ];
  return names.map((name, idx) => ({
    uid: 1001 + idx,
    name,
    content: '',
    enabled: true,
    strategy: { type: 'selective', keys: [] },
  }));
}

export function buildPreviewStoryPartEntries() {
  const names = [
    '✍️v2.0 P1：神明不在的黎明',
    '✍️v2.0 P2：于此长夜尽头',
    '✍️v2.1 P1：[支线]叶落无声',
    '✍️v3.1 P1：冰原的来信',
    '✍️v3.1 P2：远航的群星',
    '✍️v3.1 P3：落雪处的守望',
    '✍️v3.3 P1：昨夜群星（上）',
    '✍️v3.3 P2：昨夜群星 (中)',
    '✍️v3.3 P3：昨夜群星 (下)',
    '✍️v3.3 P4：春风祝颂你的旅途',
    '✍️v3.3 P5：雪线下的余烬',
    '✍️v3.4 P1：[支线](简) 边缘行者联动 - 边缘幻梦 (上)',
    '✍️v3.4 P4：我们选择天空 (上)',
  ];
  return names.map((name, idx) => ({
    uid: 2001 + idx,
    name,
    content: '',
    enabled: true,
    strategy: { type: 'selective', keys: [] },
  }));
}

export function buildPreviewHostHtml(frameScriptText, baseHref) {
  return [
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<base href="' + String(baseHref || '').replace(/"/g, '&quot;') + '">',
    '<style>' + PREVIEW_HOST_CSS + '</style>',
    '</head><body>',
    '<div class="host-shell">',
    '  <section class="host-panel">',
    '    <div class="host-head"><span>模拟酒馆状态栏与快捷键入口</span><span id="host-lock-status">当前无过渡锁</span></div>',
    '    <div class="host-entry-bar">',
    '      <button type="button" id="host-open-console">🎬 剧情控制台</button>',
    '      <button type="button" data-host-plot-view="current">顶栏·行迹</button>',
    '      <button type="button" data-host-plot-view="atlas">悬浮·行迹</button>',
    '      <button type="button" data-host-plot-view="companions">命途航标·支线</button>',
    '    </div>',
    '  </section>',
    '  <section class="host-panel host-wb-monitor">',
    '    <div class="host-head"><span>模拟世界书梗概状态监视</span><span class="host-wb-monitor-badge" id="host-wb-badge">临时载入: 0 条 · 已恢复 0 次</span></div>',
    '    <div class="host-wb-list" id="host-wb-list"></div>',
    '  </section>',
    '  <section class="host-panel host-chat-dock">',
    '    <div class="host-head"><span>模拟酒馆对话输入框 (#send_textarea)</span><span class="host-toast" id="host-toast"></span></div>',
    '    <textarea id="send_textarea" placeholder="跳转弹窗点击「一键填入输入框」后，过渡指令会自动写入此处..."></textarea>',
    '    <div class="host-chat-actions">',
    '      <span id="host-depth-label">当前楼层：16</span>',
    '      <div class="host-chat-btns">',
    '        <button type="button" id="host-clear-input">清空</button>',
    '        <button type="button" class="is-primary" id="host-send-msg">模拟发送 (+2楼)</button>',
    '      </div>',
    '    </div>',
    '  </section>',
    '</div>',
    '<scr' + 'ipt>' + frameScriptText.replace(/<\/script/gi, '<\\/script') + '</scr' + 'ipt>',
    '</body></html>',
  ].join('');
}

export function buildPreviewOuterHtml({ frameScriptJson, hostTemplateJson }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>漂泊行迹 · 独立交互预览器</title>
<style>${PREVIEW_OUTER_CSS}</style>
</head>
<body>
  <header class="pv-bar" id="pv-bar">
    <span class="pv-brand">✧ 漂泊行迹预览</span>
    <button type="button" class="pv-btn" id="pv-collapse-btn">收起工具栏</button>
    <div class="pv-controls">
      <div class="pv-group" aria-label="测试剧本预设">
        <button type="button" class="pv-btn" data-sc="v10_end">v1.0 P3 主线末尾</button>
        <button type="button" class="pv-btn is-active" data-sc="v13_ps">v1.3 后日谈（安可+椿）</button>
        <button type="button" class="pv-btn" data-sc="v20_ps">v2.0 后日谈</button>
        <button type="button" class="pv-btn" data-sc="v33_mid">v3.3 P1 主线中途</button>
        <button type="button" class="pv-btn" data-sc="v38_latest">v3.8 最新后日谈</button>
        <button type="button" class="pv-btn" data-sc="comp_yinlin">正在进行吟霖支线(上)</button>
        <button type="button" class="pv-btn" data-sc="ai_advance">模拟 AI 请求推进</button>
        <button type="button" class="pv-btn" data-sc="depth_zero">0 楼开局</button>
      </div>
      <div class="pv-group" aria-label="模拟操作">
        <button type="button" class="pv-btn" id="pv-broken-btn">模拟 CDN 裂图：关</button>
        <button type="button" class="pv-btn" id="pv-next-floor-btn">模拟下一轮对话 (+2楼)</button>
        <button type="button" class="pv-btn" id="pv-open-atlas-btn">打开总览</button>
        <button type="button" class="pv-btn" id="pv-open-comp-btn">支线视图</button>
        <button type="button" class="pv-btn" id="pv-reset-prefs-btn">重置引导与视图偏好</button>
      </div>
      <div class="pv-group" aria-label="视口与检查">
        <button type="button" class="pv-btn is-active" data-vp="desktop">桌面 100%</button>
        <button type="button" class="pv-btn" data-vp="mobile">手机 390×844</button>
        <button type="button" class="pv-btn" data-vp="narrow">窄屏 375×667</button>
        <button type="button" class="pv-btn" data-vp="landscape">横屏 667×375</button>
        <button type="button" class="pv-btn" id="pv-theme-btn">深/浅色</button>
        <button type="button" class="pv-btn" id="pv-insp-toggle">MVU 快照</button>
        <span class="pv-badge is-gold" id="pv-floor-badge">楼层: 16</span>
        <span class="pv-badge" id="pv-wb-badge">临时梗概: 关</span>
        <span class="pv-badge" id="pv-input-badge">输入框: 空</span>
        <span class="pv-badge" id="pv-err-badge">0 错误</span>
      </div>
    </div>
  </header>
  <main class="pv-main">
    <div class="pv-canvas" id="pv-canvas" data-vp="desktop">
      <iframe class="pv-frame" id="pv-frame" src="about:blank" title="漂泊行迹交互舞台"></iframe>
    </div>
    <aside class="pv-inspector" id="pv-inspector" hidden>
      <div class="pv-insp-head">
        <span>实时 Mock MVU · stat_data.剧情 &amp; _storyState</span>
        <button type="button" class="pv-btn" id="pv-insp-refresh">刷新</button>
      </div>
      <pre class="pv-insp-body" id="pv-insp-body">等待读取...</pre>
    </aside>
  </main>
  <script>
    window.__WUWA_ASSET_BASE_OVERRIDE__ = '../../';
    (function () {
      const frame = document.getElementById('pv-frame');
      const bar = document.getElementById('pv-bar');
      const canvas = document.getElementById('pv-canvas');
      const inspector = document.getElementById('pv-inspector');
      const inspBody = document.getElementById('pv-insp-body');
      const errBadge = document.getElementById('pv-err-badge');
      const floorBadge = document.getElementById('pv-floor-badge');
      const wbBadge = document.getElementById('pv-wb-badge');
      const inputBadge = document.getElementById('pv-input-badge');
      const brokenBtn = document.getElementById('pv-broken-btn');
      let brokenOn = false;

      const frameScriptText = ${frameScriptJson};
      const stageHtml = ${hostTemplateJson}
        .replace('__BASE_HREF__', window.location.href.replace(/"/g, '&quot;'))
        .replace('__FRAME_SCRIPT__', () => frameScriptText.replace(/<\\/script/gi, '<\\\\/script'));

      const fDoc = frame.contentDocument;
      fDoc.open();
      fDoc.write(stageHtml);
      fDoc.close();

      function sendToStage(payload) { frame.contentWindow?.postMessage(payload, '*'); }

      document.getElementById('pv-collapse-btn')?.addEventListener('click', (e) => {
        bar.classList.toggle('is-collapsed');
        e.currentTarget.textContent = bar.classList.contains('is-collapsed') ? '展开工具栏' : '收起工具栏';
      });
      document.querySelectorAll('[data-sc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-sc]').forEach((b) => b.classList.toggle('is-active', b === btn));
          sendToStage({ type: 'load-scenario', key: btn.dataset.sc, view: 'current', openAfter: true });
        });
      });
      document.querySelectorAll('[data-vp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-vp]').forEach((b) => b.classList.toggle('is-active', b === btn));
          canvas.dataset.vp = btn.dataset.vp;
        });
      });
      brokenBtn?.addEventListener('click', () => {
        brokenOn = !brokenOn;
        window.__WUWA_SIMULATE_BROKEN_CDN__ = brokenOn;
        brokenBtn.textContent = brokenOn ? '模拟 CDN 裂图：开' : '模拟 CDN 裂图：关';
        brokenBtn.classList.toggle('is-danger', brokenOn);
        sendToStage({ type: 'toggle-broken-cdn', enabled: brokenOn });
      });
      document.getElementById('pv-next-floor-btn')?.addEventListener('click', () => sendToStage({ type: 'advance-depth' }));
      document.getElementById('pv-open-atlas-btn')?.addEventListener('click', () => sendToStage({ type: 'open-plot', view: 'atlas' }));
      document.getElementById('pv-open-comp-btn')?.addEventListener('click', () => sendToStage({ type: 'open-plot', view: 'companions' }));
      document.getElementById('pv-reset-prefs-btn')?.addEventListener('click', () => sendToStage({ type: 'reset-prefs' }));
      document.getElementById('pv-theme-btn')?.addEventListener('click', () => sendToStage({ type: 'toggle-theme' }));
      document.getElementById('pv-insp-toggle')?.addEventListener('click', () => {
        inspector.hidden = !inspector.hidden;
        if (!inspector.hidden) sendToStage({ type: 'sync-snapshot' });
      });
      document.getElementById('pv-insp-refresh')?.addEventListener('click', () => sendToStage({ type: 'sync-snapshot' }));

      window.addEventListener('message', (ev) => {
        const msg = ev?.data;
        if (!msg || msg.type !== 'wuwa-preview-state') return;
        const errs = Array.isArray(msg.errors) ? msg.errors : [];
        errBadge.textContent = errs.length > 0 ? errs.length + ' 错误' : '0 错误';
        errBadge.classList.toggle('is-err', errs.length > 0);
        floorBadge.textContent = '楼层: ' + msg.depth;
        const wb = msg.wbTempState || {};
        wbBadge.classList.toggle('is-blue', Boolean(wb.active));
        if (wb.active) {
          const vs = Array.isArray(wb.versions) && wb.versions.length > 0 ? (wb.versions.length === 1 ? 'v' + wb.versions[0] : 'v' + wb.versions[0] + '~v' + wb.versions[wb.versions.length - 1]) : '';
          wbBadge.textContent = '临时梗概: ' + vs + ' (' + (wb.uids?.length || 0) + '条·至' + wb.expireAtDepth + '楼)';
        } else {
          wbBadge.textContent = msg.wbRestoreCount > 0 ? '临时梗概: 关 (已恢复' + msg.wbRestoreCount + '次)' : '临时梗概: 关';
        }
        const txt = String(msg.sendTextareaValue || '');
        inputBadge.classList.toggle('is-gold', txt.trim().length > 0);
        inputBadge.textContent = txt.trim().length > 0 ? '输入框: 已填入 ' + txt.length + ' 字' : '输入框: 空';
        inspBody.textContent = JSON.stringify({
          scenario: msg.scenario, depth: msg.depth, brokenCdn: msg.brokenCdn, darkMode: msg.darkMode,
          wbTempJumpBlue: wb, wbRestoreCount: msg.wbRestoreCount || 0, sendTextareaPreview: txt.slice(0, 140),
          _storyState: msg.statData?._storyState, _trans_prompt: msg.statData?._trans_prompt || null,
          指令: msg.statData?.指令, 剧情: msg.statData?.剧情, errors: errs,
        }, null, 2);
      });
    })();
  </script>
</body>
</html>`;
}

export function buildPreviewScenarios() {
  const baseDone = {
    吟霖: false, 长离: false, 折枝: false, 安可: false, 椿: false, 珂莱塔: false, 洛可可: false, 坎特蕾拉: false,
    赞妮: false, 叶落无声: false, 老人鱼海: false, 唯你的长夏永不凋落: false, 边缘行者联动: false, 璇心如月寄尘情: false,
  };
  const makeStat = (over = {}) => ({
    玩家: { 性别: '女' },
    世界: {
      当前时间: over.time || '新历 624 年 10 月 14 日 16:30',
      当前地点: over.place || '今州 · 今州城边庭',
    },
    角色: over.chars || {
      今汐: { 是否在场: true, 当前活动: '整理边庭卷宗', 关系定位: '今州令尹', 好感度: 75, 信任度: 82, 亲密度: 44 },
      长离: { 是否在场: true, 当前活动: '推演棋局', 关系定位: '今州参事', 好感度: 72, 信任度: 70, 亲密度: 40 },
    },
    剧情: {
      剧情显示: '',
      剧情权重: '',
      是否为后日谈: Boolean(over.ps),
      当前伴星: over.activeComp?.character || null,
      已完成伴星: { ...baseDone, ...(over.done || {}) },
      主线进度: {
        当前事件: over.curEvent || '前线战事暂告一段落',
        当前节点: over.curNode || '抵达目标观测点并了解现状',
        下一节点: over.nextNode || '决定接下来的行动去向',
        已完成事件: over.prevEvent || '先行启程探索',
        已完成节点: over.prevNode || '完成沿途调查',
      },
      当前长期目标: over.goal || '探寻索拉里斯频率异常与过往羁绊',
      章节终止条件: over.termCond || '当主角与同伴完成当前阶段交涉并踏出观测区时',
      战斗状态: '非战斗',
      分歧: over.branch || { '初次共鸣抉择': '发生于[v1.0] | 选择正面迎击鸣式残像潮汐 | 今州守军士气大振' },
      约定: { '同行之约': '约定状态[履行中] | 相约日落时分在边庭高台再会' },
      事件: { '鸣潮初定': '事件状态[已发生] | 协助稳固今州外围信标频率' },
      伏笔: [{ 伏笔内容: '黑海岸遗留的匿名调律频段', 指向的预期结果: '后续前往黑海岸时将产生共鸣回响' }],
      剧情触发器: { '边庭余音': { 事件类别: '支线线索', 状态: '待触发', 事件计时: '2 轮后', 事件简述: '今州城茶寮流传着新的传闻' } },
    },
    指令: { 推进剧情: Boolean(over.aiAdvance) },
    _storyState: {
      _schemaVer: 4,
      _companionMigrated: true,
      _sideQuestMigrated: true,
      majorVerIdx: over.vi ?? 0,
      partIdx: over.pi ?? 0,
      isPostScript: Boolean(over.ps),
      _anchorVer: over.anchorVer || '',
      activeCompanion: over.activeComp || null,
    },
  });

  return {
    v10_end: {
      label: 'v1.0 P3 主线末尾（触发支线提醒）',
      depth: 12,
      stat: makeStat({ vi: 0, pi: 2, ps: false, anchorVer: '1.0', place: '今州 · 怨鸟泽深处', curEvent: '渊武与秧秧协助稳定潮汐核心', curNode: '战局临近尾声，准备返回今州城汇报' }),
    },
    v13_ps: {
      label: 'v1.3 后日谈（解锁安可+椿）',
      depth: 16,
      stat: makeStat({
        vi: 3, pi: 2, ps: true, anchorVer: '1.3', place: '黑海岸 · 泰缇斯大厅',
        curEvent: '海风吹拂黑海岸花海', curNode: '泰缇斯系统平稳运行后的日常休憩',
        chars: {
          守岸人: { 是否在场: true, 当前活动: '在琴台旁轻声聆听回响', 关系定位: '黑海岸归客守望者', 好感度: 84, 信任度: 88, 亲密度: 62 },
          安可: { 是否在场: true, 当前活动: '抱着黑白羊玩偶招手', 关系定位: '黑海岸客卿', 好感度: 78, 信任度: 80, 亲密度: 30 },
          椿: { 是否在场: true, 当前活动: '倚在花廊栏杆旁注视着你', 关系定位: '黑海岸执花', 好感度: 70, 信任度: 65, 亲密度: 55 },
        },
        done: { 吟霖: true, 长离: true, 折枝: true },
      }),
    },
    v20_ps: {
      label: 'v2.0 后日谈（可任意开支线）',
      depth: 22,
      stat: makeStat({
        vi: 4, pi: 2, ps: true, anchorVer: '2.0', place: '黎那汐塔 · 拉古那城广场',
        curEvent: '狂欢节落幕后的港湾晚风', curNode: '漫步贡多拉运河沿岸，与当地伙伴自由同行',
        chars: {
          珂莱塔: { 是否在场: true, 当前活动: '端着酒杯在露台望向运河', 关系定位: '莫塔里家二小姐', 好感度: 77, 信任度: 79, 亲密度: 46 },
          洛可可: { 是否在场: true, 当前活动: '和佩洛清点剧团道具', 关系定位: '愚人剧团副手', 好感度: 71, 信任度: 74, 亲密度: 28 },
        },
        done: { 吟霖: true, 长离: true, 折枝: true, 安可: true, 椿: true },
      }),
    },
    v33_mid: {
      label: 'v3.3 P1 主线中途（跳同版后幕演示）',
      depth: 26,
      stat: makeStat({
        vi: 14, pi: 0, ps: false, anchorVer: '3.3', place: '罗伊冰原 · 星炬遗址前哨',
        curEvent: '星图回响刚刚唤醒', curNode: '准备前往雪线之下的深处遗迹',
        done: { 吟霖: true, 长离: true, 折枝: true, 安可: true, 椿: true, 珂莱塔: true, 洛可可: true, 坎特蕾拉: true, 赞妮: true, 叶落无声: true, 老人鱼海: true, 唯你的长夏永不凋落: true },
      }),
    },
    v38_latest: {
      label: 'v3.8 最新后日谈',
      depth: 36,
      stat: makeStat({
        vi: 19, pi: 1, ps: true, anchorVer: '3.8', place: '瑝珑 · 梦州烟雨长街',
        curEvent: '梦州古巷灯火通明', curNode: '抵达当前收录最新篇章的安宁后日谈',
        done: { 吟霖: true, 长离: true, 折枝: true, 安可: true, 椿: true, 珂莱塔: true, 洛可可: true, 坎特蕾拉: true, 赞妮: true, 叶落无声: true, 老人鱼海: true, 唯你的长夏永不凋落: true, 边缘行者联动: true },
      }),
    },
    comp_yinlin: {
      label: '正在进行吟霖支线(上)',
      depth: 18,
      stat: makeStat({
        vi: 3, pi: 2, ps: true, anchorVer: '1.3', place: '今州 · 城外密林据点',
        curEvent: '孤身潜入旧傀儡作坊', curNode: '与吟霖联手拆解悬丝陷阱',
        chars: { 吟霖: { 是否在场: true, 当前活动: '指尖操纵悬丝检查暗门', 关系定位: '今州巡尉旧识', 好感度: 79, 信任度: 75, 亲密度: 58 } },
        activeComp: {
          character: '吟霖', sourceVer: '1.0', stepIdx: 0,
          returnMain: { majorVerIdx: 3, partIdx: 2, isPostScript: true, _anchorVer: '1.3', progress: { 当前事件: '黑海岸花海休憩', 当前节点: '暂存的后日谈断点' } },
        },
      }),
    },
    ai_advance: {
      label: '模拟 AI 请求推进剧情',
      depth: 14,
      stat: makeStat({ vi: 0, pi: 2, ps: false, anchorVer: '1.0', aiAdvance: true, place: '今州 · 朔雷高塔外围', curEvent: '潮汐共鸣仪式圆满落幕', curNode: '已满足本章节终止条件，等待玩家确认去向', termCond: '当漂泊者平息鸣式异常波动并与今汐道别时' }),
    },
    depth_zero: {
      label: '0 楼开局（操作保护态）',
      depth: 0,
      stat: makeStat({ vi: 4, pi: 0, ps: false, anchorVer: '2.0', place: '黎那汐塔 · 初临港湾', curEvent: '乘船驶入拉古那外港', curNode: '首轮对话尚未开始' }),
    },
  };
}
