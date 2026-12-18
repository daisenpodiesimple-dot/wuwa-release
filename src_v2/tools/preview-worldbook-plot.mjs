/**
 * @file src_v2/tools/preview-worldbook-plot.mjs
 * @description 离线预览世界书仿真条目、漂泊行迹交接弹窗与 URL 查询参数确定性路由脚本
 */

export function createRichPreviewWorldbookEntries() {
  return [
    { uid: 1, name: '♀️今汐[Pro]', enabled: true, content: '今汐是处女，今州令尹，温润端方。', strategy: { type: 'selective', keys: ['今汐'] } },
    { uid: 2, name: '♀️今汐[Lite]', enabled: false, content: '今汐是处女，今州令尹简版。', strategy: { type: 'selective', keys: ['今汐'] } },
    { uid: 3, name: '♀️守岸人[Pro]', enabled: true, content: '守岸人，黑海岸守望者，星海归宿。', strategy: { type: 'selective', keys: ['守岸人'] } },
    { uid: 4, name: '♀️守岸人[Lite]', enabled: false, content: '守岸人简版。', strategy: { type: 'selective', keys: ['守岸人'] } },
    { uid: 5, name: '♀️长离[Pro]', enabled: false, content: '长离是处女，令尹参事。', strategy: { type: 'selective', keys: ['长离'] } },
    { uid: 6, name: '♀️长离[Lite]', enabled: true, content: '长离是处女，简版。', strategy: { type: 'selective', keys: ['长离'] } },
    { uid: 7, name: '♀️椿[Pro]', enabled: true, content: '椿，黑海岸执花。', strategy: { type: 'selective', keys: ['椿'] } },
    { uid: 8, name: '♀️椿[Lite]', enabled: false, content: '椿简版。', strategy: { type: 'selective', keys: ['椿'] } },
    { uid: 9, name: '♀️珂莱塔[Pro]', enabled: false, content: '珂莱塔，莫塔里家族千金。', strategy: { type: 'selective', keys: ['珂莱塔'] } },
    { uid: 10, name: '♀️珂莱塔[Lite]', enabled: true, content: '珂莱塔简版。', strategy: { type: 'selective', keys: ['珂莱塔'] } },
    { uid: 11, name: '♀️秧秧[Pro]', enabled: false, content: '秧秧，夜归军成员。', strategy: { type: 'selective', keys: ['秧秧'] } },
    { uid: 12, name: '♀️秧秧[Lite]', enabled: true, content: '秧秧简版。', strategy: { type: 'selective', keys: ['秧秧'] } },
    { uid: 13, name: '♀️卡提希娅[Pro]', enabled: false, content: '卡提希娅，黎那汐塔同行者。', strategy: { type: 'selective', keys: ['卡提希娅'] } },
    { uid: 14, name: '♀️卡提希娅[Lite]', enabled: true, content: '卡提希娅简版。', strategy: { type: 'selective', keys: ['卡提希娅'] } },
    { uid: 20, name: '✍️v1.0 P1：瑝珑序幕', enabled: true, content: '今州城主线第一幕剧情。', strategy: { type: 'selective', keys: ['v1.0'] } },
    { uid: 21, name: '✍️v1.1 P1：乘霄雪影', enabled: false, content: '乘霄山雪原篇章。', strategy: { type: 'selective', keys: ['v1.1'] } },
    { uid: 22, name: '✍️v1.3 P1：黑海岸星海', enabled: true, content: '泰缇斯枢纽与海岸守望。', strategy: { type: 'constant', keys: [] } },
    { uid: 23, name: '✍️v2.0 P1：黎那汐塔狂欢', enabled: false, content: '拉古那城狂欢节序幕。', strategy: { type: 'selective', keys: ['v2.0'] } },
    { uid: 25, name: '🎬️v1.0 瑝珑梗概', enabled: true, content: 'v1.0 瑝珑主线梗概回顾。', strategy: { type: 'selective', keys: ['v1.0'] } },
    { uid: 26, name: '🎬️v1.3 黑海岸梗概', enabled: true, content: 'v1.3 黑海岸剧情梗概。', strategy: { type: 'constant', keys: [] } },
    { uid: 27, name: '🎬️v2.0 黎那汐塔梗概', enabled: false, content: 'v2.0 黎那汐塔剧情梗概。', strategy: { type: 'selective', keys: ['v2.0'] } },
    { uid: 30, name: '🗺️🐉今州城', enabled: true, content: '瑝珑边陲重镇今州城地理设定。', strategy: { type: 'selective', keys: ['今州'] } },
    { uid: 31, name: '🗺️🌊黑海岸', enabled: true, content: '泰缇斯系统与黑海岸群岛设定。', strategy: { type: 'selective', keys: ['黑海岸'] } },
    { uid: 32, name: '📚🌍声骸机制', enabled: false, content: '声骸吸收与共鸣频率基础设定。', strategy: { type: 'selective', keys: ['声骸'] } },
    { uid: 33, name: '📚⚙️索拉里斯基础', enabled: true, content: '悲鸣、共鸣者与终端通讯基础规则。', strategy: { type: 'constant', keys: [] } },
    { uid: 90, name: '00_📌[默认]状态栏', enabled: true, content: '<status_current_variable>\n当前处于离线预览仿真环境。\n</status_current_variable>', strategy: { type: 'constant', keys: [] } },
    { uid: 99, name: '世界观秘密设定', enabled: false, content: '[WORLDBOOK_SENTINEL_SECRET] 严禁透传至电台自动配乐 Prompt 的世界书机密正文。', strategy: { type: 'selective', keys: ['秘密'] } },
  ];
}

export function createExtraScrollableFloors() {
  return [
    { message_id: 5, is_user: true, name: '漂泊者', mes: '推开茶馆二楼的雕花木窗，城南晚风混着桂花香扑面而来。“刚收到终端提醒，今晚今州城的频率读数比往常平稳得多。”' },
    { message_id: 6, is_user: false, name: '长离', mes: '长离落下一枚白子，唇角微扬：“风起之前往往最静，趁着茶汤尚温，不妨顺手核对一下今州附近的委托。”' },
    { message_id: 7, is_user: false, name: '秧秧', mes: '夜归军的巡逻灯在街角一闪而过，秧秧顺着风声望向茶馆檐下：“云陵谷南坡的余波已经减弱，明天一早就可以继续前行了。”' },
    { message_id: 8, is_user: true, name: '漂泊者', mes: '点开终端确认了几条未读飞讯，顺手把先约电台切到柔和的夜间曲目。' },
    { message_id: 9, is_user: false, name: '爱弥斯', mes: '通讯器里传来轻快的哼唱声：“我刚把新编的旋律上传进曲库啦，记得打开歌词页一起听哦！”' },
    { message_id: 10, is_user: false, name: '珂莱塔', mes: '从拉古那跨海发来的加密简讯在屏角轻闪：“莫塔里这边备好了晚宴，下一次航线经过黎那汐塔时别忘了赴约。”' },
  ];
}

export function buildPlotAndRoutingScript(defaultView = 'home') {
  return String.raw`
      // ---------- 仿真 SillyTavern 对话框与世界书按钮注册 ----------
      window.confirm = () => true;
      window.prompt = (_msg, defVal) => String(defVal ?? '3');
      window.alert = (msg) => pushToast('info', String(msg || '').slice(0, 120));
      window.replaceScriptButtons = () => {};
      window.appendInexistentScriptButtons = () => {};
      window.getButtonEvent = (name) => 'preview_btn_' + String(name || '');
      window.getWorldInfoPrompt = async () => ({
        activated: [
          { uid: 30, world: 'WuWa_Mock_World', token_count: 145 },
          { uid: 31, world: 'WuWa_Mock_World', token_count: 132 },
          { uid: 33, world: 'WuWa_Mock_World', token_count: 118 },
        ],
      });

      // ---------- 仿真漂泊行迹 <dialog>（支持真实 wuwa:plot-open → ESC → wuwa:terminal-return 往返） ----------
      let plotDialogEl = null;
      let plotReturnMeta = null;
      function closePreviewPlotDialog() {
        const ret = plotReturnMeta;
        plotReturnMeta = null;
        if (plotDialogEl) {
          try { if (plotDialogEl.open) plotDialogEl.close(); } catch {}
          plotDialogEl.remove();
          plotDialogEl = null;
        }
        if (ret) {
          window.dispatchEvent(new CustomEvent('wuwa:terminal-return', { detail: { from: 'plot', returnTab: ret.returnTab } }));
        }
      }
      window.addEventListener('wuwa:plot-open', (ev) => {
        ev.preventDefault();
        closePreviewPlotDialog();
        const detail = ev?.detail || {};
        plotReturnMeta = detail.returnToTerminal ? { returnTab: detail.returnTab || 'home' } : null;
        const theme = detail.theme === 'light' ? 'light' : 'dark';
        const dlg = document.createElement('dialog');
        dlg.className = 'wuwa-plot-trail-dialog';
        dlg.setAttribute('aria-label', '漂泊行迹');
        dlg.innerHTML =
          '<div class="pv-plot-sheet" data-theme="' + theme + '">' +
            '<div class="pv-plot-head"><h3>漂泊行迹</h3><button type="button" class="pv-plot-close" id="pv-plot-close-btn">返回终端</button></div>' +
            '<p style="margin:0 0 10px;opacity:0.78;font-size:13.5px;line-height:1.6;">当前章节：' + (SCENES[curSceneKey]?.chapterTitle || 'v1.0 P1：城南阳光与茶香') + '</p>' +
            '<p style="margin:0;opacity:0.62;font-size:12.5px;">按 ESC 或点击右上角按钮返回终端，验证跨包挂起与恢复往返。</p>' +
          '</div>';
        dlg.addEventListener('cancel', (e) => { e.preventDefault(); closePreviewPlotDialog(); });
        dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('#pv-plot-close-btn')) closePreviewPlotDialog(); });
        document.body.appendChild(dlg);
        dlg.showModal();
        plotDialogEl = dlg;
      });

      // ---------- URL 参数解析（确定性支持 Wave A & B 全状态验证） ----------
      const params = new URLSearchParams(window.location.search || '');
      const qMode = params.get('mode');
      const qTheme = params.get('theme');
      const qCompanion = params.get('companion');
      const qView = params.get('view') || ${JSON.stringify(defaultView)};
      const qChat = params.get('chat') || '';
      const qDrawer = params.get('drawer');
      const qPost = params.get('post') || '';
      const qDock = params.get('dock');
      const qWbTab = params.get('wbtab');
      const qFloat = params.get('float');

      if (qMode === 'ios' || qMode === 'classic') {
        try {
          localStorage.setItem('wuwa.fx.phoneHome', qMode);
          localStorage.setItem('wuwa.fx.desktopHome', qMode);
          localStorage.setItem('wuwa.fx.homeMode', qMode);
        } catch {}
      }
      if (qCompanion === 'off' || qCompanion === 'left' || qCompanion === 'right' || qCompanion === 'float') {
        try { localStorage.setItem('wuwa.fx.pcCompanion', qCompanion); } catch {}
      }
      if (qDrawer === '1' || qDrawer === '0') {
        try {
          localStorage.setItem('wuwa.fx.pcDrawer.group', qDrawer);
          localStorage.setItem('wuwa.fx.pcDrawer.dm', qDrawer);
        } catch {}
      }
      if (qTheme === 'dark' || qTheme === 'light') {
        globalVars.fx_theme_mode = qTheme;
        try { localStorage.setItem('cg_gallery_theme', qTheme); } catch {}
        try {
          const wbRaw = JSON.parse(localStorage.getItem('wuwa_wb_v4_0_settings') || '{}') || {};
          wbRaw.uiDarkMode = qTheme === 'dark';
          wbRaw.floatVisible = qFloat === '1' || qView === 'worldbook-float';
          localStorage.setItem('wuwa_wb_v4_0_settings', JSON.stringify(wbRaw));
        } catch {}
      } else {
        try {
          const wbRaw = JSON.parse(localStorage.getItem('wuwa_wb_v4_0_settings') || '{}') || {};
          if (qFloat === '1' || qView === 'worldbook-float') wbRaw.floatVisible = true;
          else if (wbRaw.floatVisible === undefined) wbRaw.floatVisible = false;
          localStorage.setItem('wuwa_wb_v4_0_settings', JSON.stringify(wbRaw));
        } catch {}
      }
      // 跳过世界书首次使用说明弹窗干扰截图
      try {
        localStorage.setItem('wuwa_wb_v4_tutorial_seen', '1');
        localStorage.setItem('wuwa_wb_v4_0_tutorial_seen', '1');
      } catch {}

      function applyDockOpen(open) {
        const dock = document.getElementById('pv-inspector-dock');
        const fab = document.getElementById('pv-dev-toggle');
        if (dock) dock.hidden = !open;
        if (fab) fab.setAttribute('aria-expanded', String(Boolean(open)));
      }
      if (qDock === '1') applyDockOpen(true);

      const waitMs = (ms) => new Promise((r) => nativeSetTimeout(r, ms));
      async function waitForCond(pred, timeoutMs = 2400, stepMs = 25) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (pred()) return true;
          await waitMs(stepMs);
        }
        return Boolean(pred());
      }

      async function openRadioLyricsDeterministic() {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'home' } }));
        await waitMs(60);
        const panel = document.getElementById('fx-main-panel');
        const radioBtn = panel?.querySelector('[data-home-app="radio"], [data-rail-action="radio"], #fx-discover-open-radio');
        if (radioBtn) {
          radioBtn.click();
        } else {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
          await waitMs(80);
          document.getElementById('fx-discover-open-radio')?.click();
        }
        await waitForCond(() => document.getElementById('fx-view-radio')?.classList.contains('active'), 1800);
        await waitMs(120);
        const libTab = document.querySelector('#fx-view-radio .am-tab-btn[data-tab="library"]');
        libTab?.click();
        await waitMs(80);
        document.querySelector('#fx-view-radio [data-cat="all-songs"]')?.click();
        await waitForCond(() => Boolean(document.querySelector('#detailTrackList [data-track-id]')), 1600);
        const targetTrack = document.querySelector('#detailTrackList [data-track-id="28_001"]') || document.querySelector('#detailTrackList [data-track-id]');
        targetTrack?.click();
        await waitMs(160);
        const miniBar = document.querySelector('#fx-view-radio #miniPlayer, #fx-view-radio .mini-player');
        if (!document.getElementById('nowPlayingSheet')?.classList.contains('open')) miniBar?.click();
        await waitForCond(() => document.getElementById('nowPlayingSheet')?.classList.contains('open'), 1500);
        await waitMs(100);
        const lyrBtn = document.getElementById('npLyricsToggleBtn');
        if (lyrBtn && !document.getElementById('nowPlayingSheet')?.classList.contains('mode-lyrics')) {
          lyrBtn.disabled = false;
          lyrBtn.classList.remove('is-disabled');
          lyrBtn.click();
        }
        await waitMs(220);
        const audio = document.querySelector('#fx-view-radio audio') || document.querySelector('audio');
        if (audio) {
          try { audio.currentTime = 7; audio.dispatchEvent(new Event('timeupdate')); } catch {}
        }
      }

      async function openChat(charOrGroupKey, opts = {}) {
        const key = String(charOrGroupKey || '').trim();
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } }));
        await waitForCond(() => Boolean(document.querySelector('#fx-contact-container .fx-contact-item')), 1600);
        const items = Array.from(document.querySelectorAll('#fx-contact-container .fx-contact-item'));
        const matched = key
          ? items.find((el) => el.getAttribute('data-char') === key || el.getAttribute('data-key') === key || el.textContent?.includes(key))
          : items[0];
        (matched || items[0])?.click();
        await waitForCond(() => document.getElementById('fx-view-chat')?.classList.contains('active'), 1200);
        await waitMs(90);
        if (typeof opts.drawer === 'boolean') {
          const pages = document.querySelector('.fx-thread-pages');
          const toggleBtn = document.getElementById('fx-chat-drawer-toggle');
          const isOpen = Boolean(pages?.classList.contains('fx-info-drawer-open'));
          if (toggleBtn && isOpen !== opts.drawer) {
            toggleBtn.click();
            await waitMs(80);
          }
        }
      }

      async function openForumPost(postId) {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
        await waitMs(80);
        document.getElementById('fx-discover-open-forum')?.click();
        await waitForCond(() => document.getElementById('fx-view-forum')?.classList.contains('active'), 1400);
        await waitMs(100);
        const cards = Array.from(document.querySelectorAll('#fx-frm-feed .fx-frm-card'));
        const card = postId ? cards.find((el) => el.getAttribute('data-id') === postId || el.getAttribute('data-post-id') === postId) : cards[0];
        (card || cards[0])?.click();
        await waitMs(100);
      }

      function setTheme(theme) {
        const panel = document.getElementById('fx-main-panel');
        const cur = panel?.getAttribute('data-theme') || 'dark';
        if (theme !== 'dark' && theme !== 'light') return;
        if (cur !== theme) document.getElementById('fx-theme-switch')?.click();
      }

      function setMode(mode) {
        if (mode !== 'ios' && mode !== 'classic') return;
        const sel = window.innerWidth <= 680 ? 'input[name="fx-phone-home"][value="' + mode + '"]' : 'input[name="fx-desktop-home"][value="' + mode + '"]';
        const input = document.querySelector(sel);
        if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
      }

      function setCompanion(mode) {
        if (!['off', 'left', 'right', 'float'].includes(mode)) return;
        document.querySelector('#fx-pc-companion-seg button[data-val="' + mode + '"]')?.click();
      }

      async function openWorldbook(tab = 'chars', opts = {}) {
        const panel = document.getElementById('fx-main-panel');
        const theme = panel?.getAttribute('data-theme') || globalVars.fx_theme_mode || 'dark';
        if (opts.floatMonitor) {
          const mon = document.getElementById('wb-float-monitor');
          if (mon) mon.style.display = 'block';
        }
        window.dispatchEvent(new CustomEvent('wuwa:worldbook-open', {
          cancelable: true,
          detail: { source: 'preview', tab: tab || 'chars', theme, returnToTerminal: false },
        }));
        await waitMs(100);
      }

      function toggleWorldbookFloat(show) {
        const mon = document.getElementById('wb-float-monitor');
        if (mon) mon.style.display = show ? 'block' : 'none';
      }

      function getDiagnostics() {
        const panel = document.getElementById('fx-main-panel');
        return {
          runtimeErrors: [...runtimeErrors],
          panelCount: document.querySelectorAll('#fx-main-panel').length,
          wbCount: document.querySelectorAll('#wb-switcher-panel').length,
          theme: panel?.getAttribute('data-theme') || '',
          mode: panel?.getAttribute('data-home-mode') || '',
          companion: panel?.getAttribute('data-pc-companion') || 'off',
        };
      }

      async function jumpToPreviewView(target, opts = {}) {
        if (target === 'worldbook' || target === 'worldbook-float') {
          await openWorldbook(opts.tab || qWbTab || 'chars', { floatMonitor: target === 'worldbook-float' || qFloat === '1' });
          return;
        }
        if (target === 'plot') {
          const panel = document.getElementById('fx-main-panel');
          const theme = panel?.getAttribute('data-theme') || globalVars.fx_theme_mode || 'dark';
          window.dispatchEvent(new CustomEvent('wuwa:plot-open', {
            cancelable: true,
            detail: { source: 'terminal', theme, returnToTerminal: true, returnTab: 'home' },
          }));
          return;
        }
        if (target === 'radio-lyrics') {
          await openRadioLyricsDeterministic();
          return;
        }
        if (target === 'home' || target === 'feixun' || target === 'cg' || target === 'discover' || target === 'me') {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: target } }));
          return;
        }
        if (target === 'settings' || target === 'set-general' || target === 'set-feixun' || target === 'api' || target === 'about' || target === 'wallet') {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'me' } }));
          await waitMs(80);
          const btnMap = {
            settings: '#fx-me-open-general',
            'set-general': '#fx-me-open-general',
            'set-feixun': '#fx-me-open-feixun',
            api: '#fx-api-btn',
            about: '#fx-me-open-about',
            wallet: '#fx-me-open-wallet',
          };
          document.querySelector(btnMap[target] || '#fx-me-open-general')?.click();
          return;
        }
        if (target === 'chat' || target === 'chat-group' || target === 'chat-dm' || target === 'chat-info' || target === 'chat-dm-info') {
          const key = opts.chat || qChat || (target === 'chat-dm' || target === 'chat-dm-info' ? '今汐' : (target === 'chat-group' || target === 'chat-info' ? 'group_jinzhou' : ''));
          const drawer = typeof opts.drawer === 'boolean'
            ? opts.drawer
            : (qDrawer === '1' ? true : qDrawer === '0' ? false : (target === 'chat-info' || target === 'chat-dm-info' ? true : undefined));
          await openChat(key, { drawer });
          return;
        }
        if (target === 'forum-detail') {
          await openForumPost(opts.post || qPost || 'frm_pv_1');
          return;
        }
        if (['moments', 'forum', 'bounty', 'oracle', 'radio'].includes(target)) {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
          await waitMs(80);
          document.getElementById('fx-discover-open-' + target)?.click();
          if (target === 'forum' && (opts.post || qPost)) {
            await waitMs(120);
            await openForumPost(opts.post || qPost);
          }
        }
      }
      window.__PREVIEW_API__ = {
        jumpToPreviewView, openChat, openForumPost, setTheme, setMode, setCompanion,
        openRadioLyricsDeterministic, openWorldbook, toggleWorldbookFloat, getDiagnostics,
      };
  `;
}
