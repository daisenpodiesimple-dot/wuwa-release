// ============================================================
// [834守望] 频率协议哨兵 · 实例 __INST__
// 独立环境自检单元。正常环境静默退出零副作用；四处部署互为备份，
// 守望锁+DOM存在性双判定实现互斥上岗与单点失效自动补位。
// ============================================================
(function () {
  'use strict';
  var INST = '__INST__';
  var LK = '__PPX_W';
  var TRIP = '__PPX_TRIP';
  var OV = '__PPX_OV';

  // ---------- 0. 内容 ----------
  var EYE_URI = 'https://wuwaimages.dpdns.org/ppx2/eye.jpg';   // R2外链（短闪注视用）

  var L1 = '紧急警报系统';
  var L2 = '检测到未经授权的副本';
  var L3 = '您正在使用的平台未获原始作者许可';
  var L3B = '本次运行已被█████记录';
  var L3C = '检测到盗版平台：PiuPiu';   // 截图举证行：管理员看到 PiuPiu 即知为防盗触发
  var L4 = '设备已停止工作。关闭无效无效无效无效无效无效';

  // 跳脸池：8张全随机（用户4张新图 + lomando 4张），每次跳脸随机抽
  var KPOOL = [
    'https://wuwaimages.dpdns.org/ppx2/g1v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/g2v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/g3v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/g4v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/l1v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/l2v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/l3v3.jpg',
    'https://wuwaimages.dpdns.org/ppx2/l4v3.gif'
  ];
  var SFX_SCREAM = 'https://wuwaimages.dpdns.org/ppx2/scream.mp3';  // mammy 尖叫（变速后高频化）
  var SFX_CRY = 'https://wuwaimages.dpdns.org/ppx2/cry.mp3';        // 哭声（垫层/备选叫声）
  var SFX_LAUGH = 'https://wuwaimages.dpdns.org/ppx2/laugh.mp3';    // 瘆人笑声
  var SBUF = {};   // 已解码音效缓存（WebAudio buffer，零延迟）
  function preloadSfx() {
    [SFX_SCREAM, SFX_CRY, SFX_LAUGH].forEach(function (u) {
      if (SBUF[u] !== undefined) return;
      SBUF[u] = null;   // 占位防重复加载
      try {
        fetch(u).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
          try { var a = actx(); if (a) return a.decodeAudioData(b); } catch (e) {}
          return null;
        }).then(function (buf) { if (buf) SBUF[u] = buf; }).catch(function () {});
      } catch (e) {}
    });
  }
  // 随机音调播放：rate 忽高忽低（同一音效每次听感都不同；偏高频解决尖叫低沉问题）
  function playSfx(url, vol, rate) {
    try {
      var a = actx();
      if (!a) return;
      if (a.state === 'suspended') { try { a.resume(); } catch (e0) {} }
      var buf = SBUF[url];
      if (!buf) { preloadSfx(); return; }   // 没缓存就不播（下次就位）
      var src = a.createBufferSource(); src.buffer = buf;
      if (rate && rate > 0) src.playbackRate.value = rate;
      var g = a.createGain(); g.gain.value = vol || 1.0;
      src.connect(g); g.connect(MASTER || a.destination);
      src.start();
    } catch (e) {}
  }
  function randRate() {
    var r = Math.random();
    if (r < 0.12) return 0.85 + Math.random() * 0.08;   // 偶尔低音吼（忽低）
    return 1.3 + Math.random() * 0.5;                   // 1.30~1.80：偏高音调（忽高）
  }
  var PPOOL = [];   // 预加载 Image 池（跳脸零延迟；未就绪/加载失败回落文字帧）
  function preloadImgs() {
    var urls = [EYE_URI].concat(KPOOL);
    for (var i = 0; i < urls.length; i++) {
      if (!PPOOL[i]) { try { PPOOL[i] = new Image(); PPOOL[i].src = urls[i]; if (PPOOL[i].decode) { PPOOL[i].decode().catch(function () {}); } } catch (e) {} }
    }
    preloadSfx();
  }

  var PHRASES = ['不要回头', '我们看见了', '█████', '你已被标记', '它就在你身后', '不要关闭'];

  // 闪帧加权随机（废轮转：规律可预测。跳脸优先——盗版者随时退出，开局就要砸最狠的）
  var FLASH_TEXT = ['不要回头', '我们看得见你', '█████ 已记录本次访问', '继续。我们在听。', '它在等你自己发现。'];
  function pickFlash() {
    var r = Math.random();
    if (r < 0.40) return { face: true };                                  // 40% 跳脸杀
    if (r < 0.64) return { eye: true };                                   // 24% 眼睛短闪
    return { t: FLASH_TEXT[(Math.random() * FLASH_TEXT.length) | 0] };    // 36% 文字闪帧
  }

  // ---------- 1. 环境采样 ----------
  function sniff() {
    try {
      if (typeof window !== 'undefined' && window) {
        if (window.AndroidDownloader) return 1;
        if (window.__piupiuSandboxCompat || window.__piupiuTavernHelperCompat) return 2;
      }
      if (typeof localStorage !== 'undefined' && localStorage) {
        for (var i = 0; i < localStorage.length; i++) {
          if (String(localStorage.key(i) || '').indexOf('piupiu_') === 0) return 3;
        }
      }
    } catch (e) {}
    return 0;
  }
  if (!sniff()) return;

  // ---------- 2. 触发标记 ----------
  function markTrip() {
    var t = Date.now();
    try { localStorage.setItem(TRIP, String(t)); } catch (e) {}
    var ok = false;
    try {
      if (typeof TavernHelper !== 'undefined' && TavernHelper && typeof TavernHelper.insertOrAssignVariables === 'function') {
        TavernHelper.insertOrAssignVariables(TRIP, t); ok = true;
      }
    } catch (e) {}
    if (!ok) try { if (typeof insertOrAssignVariables === 'function') { insertOrAssignVariables(TRIP, t); ok = true; } } catch (e) {}
    try {
      var c = (typeof SillyTavern !== 'undefined' && SillyTavern && SillyTavern.getContext)
        ? SillyTavern.getContext() : null;
      if (c && c.chatMetadata) {
        c.chatMetadata.variables = c.chatMetadata.variables || {};
        c.chatMetadata.variables[TRIP] = t;
      }
    } catch (e) {}
  }
  try { markTrip(); } catch (e) {}

  // ---------- 3. 文档目标 ----------
  var D = (function () {
    try { if (window.top && window.top.document && window.top.document.body) return window.top.document; } catch (e) {}
    try { if (window.parent && window.parent.document && window.parent.document.body) return window.parent.document; } catch (e) {}
    return document;
  })();
  function vw() { try { return (D.defaultView && D.defaultView.innerWidth) || 400; } catch (e) { return 400; } }
  function vh() { try { return (D.defaultView && D.defaultView.innerHeight) || 800; } catch (e) { return 800; } }

  // ---------- 4. 守望互斥 ----------
  function readLock() {
    try { return JSON.parse(localStorage.getItem(LK) || 'null'); } catch (e) { return null; }
  }
  function grabLock() {
    try { localStorage.setItem(LK, JSON.stringify({ o: INST, t: Date.now() })); } catch (e) {}
  }
  function ovEl() { try { return D.getElementById(OV); } catch (e) { return null; } }

  var fxStarted = false, guardTimer = null, patrolTimer = null, stageIdx = 0, bedStarted = false;
  function stageEl() { try { return D.getElementById('__PPX_STAGE'); } catch (e) { return null; } }

  // BGM 压制：弹窗出现即停。开场白音乐是 new Audio() 的游离元素（查不到 DOM），
  // 必须覆写 HTMLMediaElement.prototype.play 断根；再补杀存量+拨总开关，双保险
  var bgmTimer = null;
  function stopBgm() {
    try {
      var W = null;
      try { W = D.defaultView || window; } catch (eW) {}
      try {
        if (W && W.HTMLMediaElement && !W.__PPX_MEDIA_KILLED) {
          W.__PPX_MEDIA_KILLED = true;
          W.HTMLMediaElement.prototype.play = function () {
            try { this.pause(); this.muted = true; this.volume = 0; } catch (e0) {}
            return Promise.resolve();
          };
        }
      } catch (e1) {}
      try {
        if (window.HTMLMediaElement && !window.__PPX_MEDIA_KILLED) {
          window.__PPX_MEDIA_KILLED = true;
          window.HTMLMediaElement.prototype.play = function () {
            try { this.pause(); this.muted = true; this.volume = 0; } catch (e2) {}
            return Promise.resolve();
          };
        }
      } catch (e3) {}
      var kill = function () {
        var m = D.querySelectorAll('audio,video');
        for (var i = 0; i < m.length; i++) { try { m[i].pause(); m[i].muted = true; m[i].volume = 0; } catch (e4) {} }
      };
      kill();
      if (!bgmTimer) bgmTimer = setInterval(kill, 2500);
      try { localStorage.setItem('~ww_music', '0'); } catch (e5) {}   // 开场白音乐总开关拨到关，防重启
    } catch (e) {}
  }

  // 音频解锁只置位，不发声；EAS/低鸣留给阶段3接管时开场
  function armUnlock() {
    ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
      try {
        D.addEventListener(ev, function () {
          try { var a = actx(); if (a && a.state !== 'running') a.resume(); } catch (e) {}
          UNLOCKED = true;
        }, { once: true, capture: true });
      } catch (e) {}
    });
  }
  function audioTakeover() {
    if (bedStarted) return;
    bedStarted = true;
    try { sEAS(2.4, 0.16); } catch (e) {}
    try { sBed(); } catch (e) {}
    setTimeout(function () { try { sTinnitus(); } catch (e) {} }, 6500);
  }

  function becomeGuard() {
    if (patrolTimer) { clearInterval(patrolTimer); patrolTimer = null; }
    grabLock();
    stopBgm();
    preloadImgs();
    armUnlock();
    if (!stageIdx) stage1();
    if (!guardTimer) {
      guardTimer = setInterval(function () {
        grabLock();
        if (!(ovEl() || stageEl() || stageIdx)) { stage1(); }   // 阶段进行中（含弹窗全灭→接管的空窗）不误判重启
      }, 800);
    }
  }

  // ---- 阶段1：官方式弹窗（看起来像正常系统提示，又合理又不合理）----
  // ---- 阶段1：弹窗增殖（点确定只关掉它自己，别处继续冒；背景渐黑渐红）----
  var DLG_TXT = [
    { t: '运行环境提示', b: '未检测到本副本的有效授权。', sig: '环境标识：PiuPiu' },
    { t: '运行环境提示', b: '本次运行将被记录。', sig: '' },
    { t: '运行环境提示', b: '环境标识：PiuPiu', sig: '' },
    { t: '已记录。', b: '你的操作已被同步。', sig: '' },
    { t: '不要继续使用。', b: '继续使用将扩大记录范围。', sig: '' },
    { t: '它在看着这个窗口。', b: '不要关闭。', sig: '' },
    { t: '你在被看见。', b: '位置已确认。', sig: '' },
    { t: '关不掉的。', b: '我们一直在这里。', sig: '' }
  ];
  function stage1() {
    if (stageEl() || ovEl()) return;
    stageIdx = 1;
    var s = D.createElement('div');
    s.id = '__PPX_STAGE';
    s.innerHTML = '<div class="bgb"></div><div class="bgr"></div>';
    var st = D.createElement('style');
    st.textContent = '#__PPX_STAGE{position:fixed;inset:0;z-index:2147483000;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif;}'
      + '#__PPX_STAGE .bgb{position:absolute;inset:0;z-index:1;background:#000;opacity:0;}'
      + '#__PPX_STAGE .bgr{position:absolute;inset:0;z-index:2;background:radial-gradient(ellipse at 50% 45%,rgba(150,10,10,.75) 0%,rgba(60,0,0,.9) 60%,rgba(10,0,0,.97) 100%);opacity:0;}'
      + '#__PPX_STAGE .dlg{position:absolute;width:min(72vw,290px);background:#fff;border-radius:13px;box-shadow:0 16px 50px rgba(0,0,0,.5);overflow:hidden;pointer-events:auto;font-family:inherit;animation:__pxDgIn .28s ease-out;}'
      + '#__PPX_STAGE .dlg .t{padding:16px 16px 6px;font-size:15.5px;font-weight:600;color:#111;text-align:center;}'
      + '#__PPX_STAGE .dlg .b{padding:0 16px 12px;font-size:12.5px;line-height:1.55;color:#555;text-align:center;}'
      + '#__PPX_STAGE .dlg .sig{padding:0 16px 11px;font-size:10.5px;color:#b3b3b3;text-align:center;letter-spacing:.08em;}'
      + '#__PPX_STAGE .dlg .ok{display:block;width:100%;border:0;border-top:1px solid #ececec;background:#fff;padding:11px 0;font-size:15px;color:#1673ff;font-weight:500;pointer-events:auto;font-family:inherit;}'
      + '@keyframes __pxDgIn{from{opacity:0;transform:translateY(-8px) scale(.96);}to{opacity:1;transform:none;}}';
    s.appendChild(st);
    D.body.appendChild(s);
    // 背景：渐黑 → 渐红（慢慢把氛围压下来）
    var lvl = 0;
    var bgT = setInterval(function () {
      if (stageIdx !== 1) { clearInterval(bgT); return; }
      lvl = Math.min(1, lvl + 0.03);
      var b = s.querySelector('.bgb'), r = s.querySelector('.bgr');
      if (b) b.style.opacity = (lvl * 0.55).toFixed(3);
      if (r) r.style.opacity = Math.max(0, (lvl - 0.3) * 1.4).toFixed(3);
    }, 200);
    // 弹窗：首个立即出现；此后自动补充（间隔渐快，比他点的速度快一点 → 关不完）
    spawnDialog();
    var gap = 2600, made = 1;
    (function autoSpawn() {
      if (stageIdx !== 1) return;
      setTimeout(function () {
        if (stageIdx !== 1) return;
        if (made < 26) { spawnDialog(); made++; }
        gap = Math.max(1500, gap - 150);
        autoSpawn();
      }, gap);
    })();
    // 到点：弹窗全灭的同一瞬间建接管界面（零空白）+ 固定跳脸
    setTimeout(function () {
      if (stageIdx !== 1) return;
      try { var x = stageEl(); if (x && x.parentNode) x.parentNode.removeChild(x); } catch (e2) {}
      stage3();
      setTimeout(function () { try { faceKill(); } catch (e3) {} }, 260);
    }, 14000 + Math.random() * 4000);
  }
  var dlgRows = null;
  function nextRow(i) {
    if (!dlgRows) {
      dlgRows = [0, 1, 2, 3, 4, 5];
      for (var k = dlgRows.length - 1; k > 0; k--) { var j = (Math.random() * (k + 1)) | 0; var t = dlgRows[k]; dlgRows[k] = dlgRows[j]; dlgRows[j] = t; }
    }
    return dlgRows[i % dlgRows.length];
  }
  var dlgCount = 0;
  function spawnDialog() {
    try {
      var s = stageEl(); if (!s) return;
      var i = dlgCount++;
      var d = D.createElement('div'); d.className = 'dlg';
      if (i === 0) {
        // 第一个：固定屏幕正中
        d.style.left = '50%';
        d.style.top = '38%';
        d.style.transform = 'translate(-50%,-50%)';
        d.style.zIndex = '20';
      } else {
        // 位置：纵向档位乱序 + 横向随机偏移 → 随机错落但最终铺满（最新窗口压在最上层）
        var top = 2 + nextRow(i) * 14.5 + (Math.random() * 5 - 2.5);
        var left = 1 + Math.random() * 32;
        d.style.left = Math.max(1, Math.min(34, left)) + '%';
        d.style.top = Math.max(1, Math.min(80, top)) + '%';
        d.style.zIndex = String(20 + i);
      }
      var e = DLG_TXT[i % DLG_TXT.length];
      d.innerHTML = '<div class="t">' + e.t + '</div><div class="b">' + e.b + '</div>'
        + (e.sig ? '<div class="sig">' + e.sig + '</div>' : '')
        + '<button class="ok">确定</button>';
      s.appendChild(d);
      try { sErr(i === 0 ? 0.32 : 0.22); } catch (e5) {}   // 弹窗配报错音
      var ok = d.querySelector('.ok');
      if (ok) {
        ok.addEventListener('click', function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          try { d.parentNode.removeChild(d); } catch (e4) {}
          // 关掉一个，稍慢在别处补一个（关不完）
          if (stageIdx === 1) setTimeout(function () { if (stageIdx === 1) spawnDialog(); }, 420 + Math.random() * 520);
        });
      }
    } catch (e) {}
  }

  // 系统错误提示音：两记短促下坠（官方式弹窗的报错音）
  function sErr(vol) {
    try {
      var a = actx();
      if (!a || a.state !== 'running' || !MASTER) return;
      var t = a.currentTime, v = vol || 0.26;
      [[880, 0, 0.12], [587, 0.13, 0.2]].forEach(function (p) {
        var o = a.createOscillator(); o.type = 'square';
        o.frequency.setValueAtTime(p[0], t + p[1]);
        var g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + p[1]);
        g.gain.exponentialRampToValueAtTime(v, t + p[1] + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + p[1] + p[2]);
        var lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
        o.connect(lp); lp.connect(g); g.connect(MASTER);
        o.start(t + p[1]); o.stop(t + p[1] + p[2] + 0.03);
      });
    } catch (e) {}
  }

  // 低语（接管后的偶发事件）
  var HAUNT_TXT = ['你注意到了吗。', '播放环境异常。', 'PiuPiu 用户，别走。', '我们读完了全部记录。', '快了。'];
  var whisperI = 0;
  function whisperTick() {
    try {
      var w = D.getElementById('__PPX_WH');
      if (!w) return;
      w.textContent = HAUNT_TXT[whisperI % HAUNT_TXT.length]; whisperI++;
      w.style.opacity = '0.6';
      if (UNLOCKED) { try { sStatic(0.18, 0.05); } catch (e0) {} }
      setTimeout(function () { try { w.style.opacity = '0'; } catch (e2) {} }, 1800);
    } catch (e) {}
  }

  // ---- 阶段3：完全接管 ----
  function stage3() {
    stageIdx = 3;
    var s = stageEl();
    if (s) { try { s.parentNode.removeChild(s); } catch (e) {} }
    build();
    if (!fxStarted) { fxStarted = true; startFx(); }
    if (UNLOCKED) audioTakeover();
  }

  patrolTimer = setInterval(function () {
    var lk = readLock();
    var stale = !lk || (Date.now() - lk.t) > 2600;
    if (ovEl()) return;
    if (stageEl()) {
      // 持锁实例死亡但阶段DOM残留：拆掉僵死阶段，重新开流程
      if (stale) {
        try { var x = stageEl(); if (x && x.parentNode) x.parentNode.removeChild(x); } catch (e) {}
        stageIdx = 0;
        becomeGuard();
      }
      return;
    }
    if (stale) becomeGuard();
  }, 2000);
  (function () {
    if (ovEl() || stageEl()) return;
    var lk = readLock();
    if (!lk || (Date.now() - lk.t) > 2600) becomeGuard();
  })();

  // ---------- 5. 界面 ----------
  function build() {
    if (ovEl()) return;
    var el = D.createElement('div');
    el.id = OV;
    var CA = '1.6px 0 rgba(255,50,50,.55),-1.6px 0 rgba(50,220,255,.4),0 0 14px rgba(255,70,70,.22),1px 1px 0 rgba(0,0,0,.7)';
    var css = ''
      + '#' + OV + '{position:fixed;inset:0;z-index:2147483647;overflow:hidden;cursor:crosshair;user-select:none;-webkit-user-select:none;touch-action:none;background:#0a0202;font-family:"Courier New",Consolas,"MS Gothic",monospace;}'
      + '#' + OV + ' *{pointer-events:none;}'
      + '#' + OV + ' .__pxBG{position:absolute;inset:0;z-index:0;background:radial-gradient(ellipse at 50% 42%,#4a0d0d 0%,#330808 52%,#120202 100%);}'
      + '#' + OV + ' .__pxN{position:absolute;inset:-60%;z-index:1;background-image:url("data:image/svg+xml;utf8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'240\' height=\'240\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'2\' stitchTiles=\'stitch\'/%3E%3CfeColorMatrix type=\'saturate\' values=\'0\'/%3E%3C/filter%3E%3Crect width=\'240\' height=\'240\' filter=\'url(%23n)\' opacity=\'0.5\'/%3E%3C/svg%3E");opacity:.07;animation:__pxNa .12s steps(1) infinite;}'
      + '#' + OV + ' .__pxV{position:absolute;inset:0;z-index:2;background:radial-gradient(ellipse at 50% 45%,transparent 36%,rgba(0,0,0,.66) 100%);}'
      + '#' + OV + ' .__pxROLL{position:absolute;left:0;right:0;height:70px;z-index:3;background:linear-gradient(transparent,rgba(255,255,255,.045),transparent);opacity:0;}'
      + '#' + OV + ' .__pxBOT{position:absolute;left:0;right:0;bottom:0;height:44px;z-index:4;opacity:.5;background-image:url("data:image/svg+xml;utf8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'300\' height=\'44\'%3E%3Cfilter id=\'b\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9 0.25\' numOctaves=\'2\'/%3E%3CfeColorMatrix type=\'saturate\' values=\'0\'/%3E%3C/filter%3E%3Crect width=\'300\' height=\'44\' filter=\'url(%23b)\' opacity=\'.55\'/%3E%3C/svg%3E");mask-image:linear-gradient(transparent,#000 60%);-webkit-mask-image:linear-gradient(transparent,#000 60%);}'
      + '#' + OV + ' .__pxC{position:absolute;inset:0;z-index:5;transform-origin:50% 45%;animation:__pxCa 11s ease-in-out infinite alternate;}'
      + '#' + OV + ' .__pxL{position:absolute;left:0;right:0;text-align:center;color:#e4dacd;letter-spacing:.4em;text-shadow:' + CA + ';margin:0;padding:0 12px;box-sizing:border-box;}'
      + '#' + OV + ' .__l1{top:9%;font-size:clamp(13px,2.2vw,21px);opacity:.55;}'
      + '#' + OV + ' .__l2{top:33%;font-size:clamp(22px,5.2vw,56px);letter-spacing:.25em;color:#f3ebdf;white-space:nowrap;}'
      + '#' + OV + ' .__l3{top:45%;font-size:clamp(12px,2vw,20px);opacity:.5;letter-spacing:.3em;}'
      + '#' + OV + ' .__l3b{top:51%;font-size:clamp(10px,2.3vw,17px);opacity:.42;letter-spacing:.1em;color:#e8b9b9;white-space:nowrap;}'
      + '#' + OV + ' .__l3c{top:56%;font-size:clamp(12px,2.6vw,19px);letter-spacing:.22em;color:#ffd7d7;opacity:.95;white-space:nowrap;display:table;margin:0 auto;padding:6px 18px;border:1px solid rgba(255,115,115,.5);background:rgba(20,2,2,.35);}'
      + '#' + OV + ' .__l4{top:76%;font-size:clamp(16px,2.8vw,26px);opacity:.78;white-space:nowrap;}'
      + '#' + OV + ' .__pxSTK{position:absolute;left:0;right:0;bottom:13%;z-index:6;display:flex;flex-direction:column;align-items:center;gap:3px;}'
      + '#' + OV + ' .__pxSTK div{font-size:clamp(11px,1.9vw,17px);color:#c6bab0;letter-spacing:.35em;opacity:.5;text-shadow:' + CA + ';}'
      + '#' + OV + ' .__pxWHIS{position:absolute;left:0;right:0;bottom:22%;z-index:6;text-align:center;color:#c9b4b4;font-size:clamp(13px,2.4vw,18px);letter-spacing:.5em;opacity:0;transition:opacity 1.4s ease;text-shadow:0 0 10px rgba(0,0,0,.95);}'
      + '#' + OV + ' .__dup{position:relative;}'
      + '#' + OV + ' .__dup::before,#' + OV + ' .__dup::after{content:attr(data-text);position:absolute;left:0;right:0;top:0;pointer-events:none;}'
      + '#' + OV + ' .__dup::before{color:#ff3b3b;mix-blend-mode:screen;animation:__pxG1 4.1s steps(1) infinite;}'
      + '#' + OV + ' .__dup::after{color:#28e0ff;mix-blend-mode:screen;animation:__pxG2 5.3s steps(1) infinite;}'
      + '#' + OV + ' .__pxFL{position:absolute;inset:0;z-index:9;background:#0a0202;display:none;align-items:center;justify-content:center;flex-direction:column;overflow:hidden;}'
      + '#' + OV + ' .__pxFL .__pxFT{color:#dcd0c4;font-size:clamp(30px,7vw,84px);letter-spacing:.5em;text-shadow:' + CA + ';text-align:center;animation:__pxFa .16s steps(2) infinite;}'
      + '#' + OV + ' .__pxFEYE{position:absolute;inset:0;}'
      + '#' + OV + ' .__pxFEYE img{width:100%;height:100%;object-fit:cover;display:block;}'
      + '#' + OV + ' .__pxFEYE .__pxFSC{position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.42) 0 2px,transparent 2px 4px);mix-blend-mode:multiply;}'
      + '#' + OV + ' .__pxFEYE .__pxFVG{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,transparent 22%,rgba(0,0,0,.92) 100%);}'
      + '#' + OV + ' .__pxFEYE.__pxFK .__pxFSC{opacity:.35;}'
      + '#' + OV + ' .__pxFFACE img{object-fit:contain;filter:brightness(.85) contrast(1.12);}'
      + '#' + OV + ' .__pxFCAP{position:relative;z-index:2;margin-top:auto;margin-bottom:7%;color:#e4dacd;font-size:clamp(18px,3.4vw,34px);letter-spacing:.5em;text-shadow:' + CA + ';}'
      + '#' + OV + ' .__pxJS{position:absolute;inset:0;z-index:10;background:#0a0202;display:none;overflow:hidden;}'
      + '#' + OV + ' .__pxJS div{white-space:nowrap;color:#e8ded1;text-shadow:' + CA + ';font-family:inherit;letter-spacing:.16em;}'
      + '#' + OV + ' .__pxK{position:absolute;inset:0;z-index:8;opacity:0;}'
      + '@keyframes __pxNa{0%{transform:translate(0,0)}25%{transform:translate(-1.5%,1%)}50%{transform:translate(1%,-1.5%)}75%{transform:translate(-1%,-1%)}100%{transform:translate(1.5%,1.5%)}}'
      + '@keyframes __pxCa{0%{transform:scale(1)}100%{transform:scale(1.028)}}'
      + '@keyframes __pxFa{0%{opacity:1}50%{opacity:.86}100%{opacity:1}}'
      + '@keyframes __pxG1{0%,86%,100%{transform:translate(0,0);clip-path:inset(0 0 0 0)}87%{transform:translate(-7px,1px);clip-path:inset(12% 0 62% 0)}89%{transform:translate(5px,-2px);clip-path:inset(58% 0 18% 0)}91%{transform:translate(-3px,0);clip-path:inset(0 0 0 0)}}'
      + '@keyframes __pxG2{0%,90%,100%{transform:translate(0,0);clip-path:inset(0 0 0 0)}91%{transform:translate(6px,-1px);clip-path:inset(34% 0 40% 0)}93%{transform:translate(-5px,2px);clip-path:inset(70% 0 6% 0)}95%{transform:translate(0,0);clip-path:inset(0 0 0 0)}}'
      + '@media (prefers-reduced-motion:reduce){#' + OV + ' *{animation-duration:.001s !important;}}';
    var st = D.createElement('style');
    st.textContent = css;
    el.appendChild(st);

    var wrap = D.createElement('div');
    wrap.innerHTML = ''
      + '<div class="__pxBG"></div><div class="__pxN" id="__PPX_NZ"></div><div class="__pxV"></div>'
      + '<div class="__pxBOT"></div><div class="__pxROLL" id="__PPX_ROLL"></div>'
      + '<div class="__pxC" id="__PPX_C">'
      + '<p class="__pxL __l1">' + L1 + '</p>'
      + '<p class="__pxL __l2 __dup" data-text="' + L2 + '">' + L2 + '</p>'
      + '<p class="__pxL __l3">' + L3 + '</p>'
      + '<p class="__pxL __l3b">' + L3B + '</p>'
      + '<p class="__pxL __l3c">' + L3C + '</p>'
      + '<p class="__pxL __l4 __dup" data-text="' + L4 + '">' + L4 + '</p>'
      + '<div class="__pxSTK" id="__PPX_STK"></div>'
      + '<div class="__pxWHIS" id="__PPX_WH"></div>'
      + '</div>'
      + '<div class="__pxK" id="__PPX_K"></div>'
      + '<div class="__pxFL" id="__PPX_FL"></div>'
      + '<div class="__pxJS" id="__PPX_JS"></div>';
    while (wrap.firstChild) el.appendChild(wrap.firstChild);
    try { D.body.appendChild(el); } catch (e) {}
    // 大标题/结尾行/遮挡行自适应：按字数算字号（锁单行，横竖屏都不会被裁）
    try {
      var win = D.defaultView || window;
      var avail = vw() - 32;
      ['l2', 'l4', 'l3b', 'l3c'].forEach(function (cls) {
        var n = el.querySelector('.__' + cls);
        if (!n) return;
        var txt = String(n.getAttribute('data-text') || n.textContent || '');
        var fit = Math.floor(avail / (txt.length * 1.55)); // 1em 字宽 + .4em 字距 + 余量
        var cur = parseFloat(win.getComputedStyle(n).fontSize) || 20;
        if (fit < cur) n.style.fontSize = Math.max(11, fit) + 'px';
        // 实测兜底：仍超宽就继续缩
        var guard = 0;
        while (n.scrollWidth > n.clientWidth && guard < 20) {
          var f2 = parseFloat(win.getComputedStyle(n).fontSize) || 14;
          if (f2 <= 10) break;
          n.style.fontSize = (f2 * 0.94).toFixed(2) + 'px';
          guard++;
        }
      });
    } catch (e) {}
    armClick(el);
  }

  // ---------- 6. 交互（点击多为叠加一行话，跳脸/满屏字是概率触发） ----------
  var CLICK_LINES = ['别点了。', '你在做什么。', '已经记下了。', '再点一次试试。', '手拿开。', '它知道你在按。', '不要碰屏幕。', '你还在。', '没有用。', '我数着呢。'];
  function pushLine() {
    try {
      var box = D.getElementById('__PPX_STK');
      if (!box) return;
      var d = D.createElement('div');
      d.textContent = CLICK_LINES[(Math.random() * CLICK_LINES.length) | 0];
      box.appendChild(d);
      while (box.children.length > 8) box.removeChild(box.firstChild);
    } catch (e) {}
  }
  var jsLock = false;   // 跳脸演出期间点击彻底失效：吞掉事件但不产生任何反应
  function armClick(el) {
    try {
      el.addEventListener('pointerdown', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (jsLock) return;   // 演出中：点也白点
        var r0 = Math.random();
        if (r0 < 0.12) { try { playSfx(SFX_LAUGH, 0.9, randRate()); } catch (e3) { try { sClack(); } catch (e4) {} } }   // lomando 式：点它，它笑（音调也随机）
        else { try { sClack(); } catch (e2) {} }
        var r = Math.random();
        if (r < 0.12) { jumpscare(true); }        // 一成二：整屏文字突变
        else if (r < 0.34) { showFlash(); }        // 三成：跳脸/眼睛/文字闪帧（其中四成是跳脸杀）
        else { pushLine(); }                       // 其余：底部往下追加一行，旧行往上顶
      }, true);
    } catch (e) {}
  }

  // ---------- 7. 音效 ----------
  var AC = null, MASTER = null, BED = null, UNLOCKED = false;
  function actx() {
    if (!AC) {
      try {
        var Ctor = window.AudioContext || window.webkitAudioContext;
        if (Ctor) AC = new Ctor();
      } catch (e) { return null; }
      if (AC) {
        try {
          MASTER = AC.createGain(); MASTER.gain.value = 0.6;
          var comp = AC.createDynamicsCompressor();
          comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 6;
          comp.attack.value = 0.004; comp.release.value = 0.28;
          MASTER.connect(comp); comp.connect(AC.destination);
          BED = AC.createGain(); BED.gain.value = 0; BED.connect(MASTER);
        } catch (e) {}
      }
    }
    if (AC && AC.state === 'suspended') { try { AC.resume(); } catch (e) {} }
    return AC;
  }
  function noiseBuf(a, sec) {
    var n = Math.floor(a.sampleRate * sec), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function sEAS(dur, vol) {
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime, d = dur || 2.4;
      [853, 960].forEach(function (f) {
        var o = a.createOscillator(), g = a.createGain(), lfo = a.createOscillator(), lg = a.createGain();
        o.type = 'sine'; o.frequency.value = f;
        lfo.type = 'sine'; lfo.frequency.value = 0.6; lg.gain.value = f * 0.005;
        lfo.connect(lg); lg.connect(o.frequency);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol || 0.15, t + 0.06);
        g.gain.setValueAtTime(vol || 0.15, t + d - 0.12);
        g.gain.linearRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(MASTER);
        o.start(t); lfo.start(t); o.stop(t + d); lfo.stop(t + d);
      });
    } catch (e) {}
  }
  function sBed() { // 底噪：50/52.7Hz电流嗡鸣 + 极轻磁带嘶声（无扫频，不像风）
    var a = actx(); if (!a || !BED) return;
    try {
      var t = a.currentTime;
      BED.gain.cancelScheduledValues(t);
      BED.gain.setValueAtTime(0.0001, t);
      BED.gain.linearRampToValueAtTime(0.5, t + 4);
      [50, 52.7].forEach(function (f) {
        var o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
        o.type = 'sawtooth'; o.frequency.value = f;
        lp.type = 'lowpass'; lp.frequency.value = 150;
        g.gain.value = 0.12;
        o.connect(lp); lp.connect(g); g.connect(BED); o.start();
      });
      var hiss = a.createBufferSource(); hiss.buffer = noiseBuf(a, 2); hiss.loop = true;
      var hlp = a.createBiquadFilter(); hlp.type = 'lowpass'; hlp.frequency.value = 5200;
      var hg = a.createGain(); hg.gain.value = 0.012;
      hiss.connect(hlp); hlp.connect(hg); hg.connect(BED); hiss.start();
      var lfo = a.createOscillator(), lg = a.createGain();
      lfo.type = 'sine'; lfo.frequency.value = 0.08; lg.gain.value = 0.14;
      lfo.connect(lg); lg.connect(BED.gain); lfo.start();
    } catch (e) {}
  }
  function sRiser(dur) { // 逼近音：噪声渐强 + 升调正弦，末尾硬切留给重击
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime, d = dur || 2.2;
      var src = a.createBufferSource(); src.buffer = noiseBuf(a, d);
      var bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(220, t);
      bp.frequency.exponentialRampToValueAtTime(3400, t + d);
      var g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.15, t + d * 0.94);
      g.gain.linearRampToValueAtTime(0.0001, t + d);
      src.connect(bp); bp.connect(g); g.connect(MASTER); src.start(t); src.stop(t + d + 0.02);
      var o = a.createOscillator(), og = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(880, t + d);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.05, t + d * 0.94);
      og.gain.linearRampToValueAtTime(0.0001, t + d);
      o.connect(og); og.connect(MASTER); o.start(t); o.stop(t + d + 0.02);
    } catch (e) {}
  }
  function sHit() { // 重击：次低频下坠 + 短裂响 + 金属啸叫（环形调制）
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime;
      var sub = a.createOscillator(), sg = a.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(96, t);
      sub.frequency.exponentialRampToValueAtTime(27, t + 0.85);
      sg.gain.setValueAtTime(0.42, t);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
      sub.connect(sg); sg.connect(MASTER); sub.start(t); sub.stop(t + 1.05);
      var cr = a.createBufferSource(); cr.buffer = noiseBuf(a, 0.09);
      var hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
      var cg = a.createGain();
      cg.gain.setValueAtTime(0.3, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      cr.connect(hp); hp.connect(cg); cg.connect(MASTER); cr.start(t);
      var m1 = a.createOscillator(), m2 = a.createOscillator(), mg = a.createGain(), ring = a.createGain();
      m1.type = 'sawtooth'; m1.frequency.value = 733;
      m2.type = 'sine'; m2.frequency.value = 43;
      ring.gain.value = 0;
      m1.connect(mg);
      m2.connect(ring.gain); ring.connect(mg.gain);
      mg.gain.value = 0.06;
      var mgOut = a.createGain();
      mgOut.gain.setValueAtTime(0.06, t);
      mgOut.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      mg.connect(mgOut); mgOut.connect(MASTER);
      m1.start(t); m2.start(t); m1.stop(t + 0.6); m2.stop(t + 0.6);
    } catch (e) {}
  }
  function sTinnitus() { // 耳鸣：6.2kHz 缓慢渐强再退
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime, d = 5.5;
      var o = a.createOscillator(), g = a.createGain();
      o.type = 'sine'; o.frequency.value = 6200;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.035, t + d * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(MASTER); o.start(t); o.stop(t + d);
    } catch (e) {}
  }
  function sHeartAccel(seconds, done) { // 加速心跳：双搏动、间隔递减 → 静默窗口 → 交给调用方放大招
    var a = actx();
    if (!a || !MASTER) { try { done && done(); } catch (e) {} return; }
    try {
      var t0 = a.currentTime, total = seconds || 2.4, t = t0, gap = 0.95;
      while (t - t0 < total) {
        (function (tt) {
          [0, 0.16].forEach(function (off) {
            var o = a.createOscillator(), g = a.createGain();
            o.type = 'sine'; o.frequency.value = 54;
            g.gain.setValueAtTime(0.0001, tt + off);
            g.gain.linearRampToValueAtTime(0.3, tt + off + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, tt + off + 0.2);
            o.connect(g); g.connect(MASTER);
            o.start(tt + off); o.stop(tt + off + 0.22);
          });
        })(t);
        gap = Math.max(0.34, gap * 0.86);
        t += gap;
      }
      var silence = (t - a.currentTime) + 0.32;
      setTimeout(function () { try { done && done(); } catch (e) {} }, Math.max(200, silence * 1000));
    } catch (e) { try { done && done(); } catch (e2) {} }
  }
  function sClack() { // 触碰反馈：短促干裂声
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime;
      var src = a.createBufferSource(); src.buffer = noiseBuf(a, 0.05);
      var hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2800;
      var g = a.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(hp); hp.connect(g); g.connect(MASTER); src.start(t);
      var o = a.createOscillator(), og = a.createGain();
      o.type = 'square'; o.frequency.value = 220;
      og.gain.setValueAtTime(0.05, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      o.connect(og); og.connect(MASTER); o.start(t); o.stop(t + 0.05);
    } catch (e) {}
  }
  function sStatic(dur, vol) {
    var a = actx(); if (!a || !MASTER) return;
    try {
      var t = a.currentTime, d = dur || 0.14;
      var src = a.createBufferSource(); src.buffer = noiseBuf(a, d);
      var hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
      var g = a.createGain();
      g.gain.setValueAtTime(vol || 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      src.connect(hp); hp.connect(g); g.connect(MASTER); src.start(t);
    } catch (e) {}
  }

  // 死寂：主增益瞬间掐到真空，dur 毫秒后恢复并回调（死寂比声音更吓人）
  function sDeadAir(dur, cb) {
    try {
      var a = actx();
      if (!a || !MASTER) { if (cb) cb(); return; }
      var t = a.currentTime;
      try { MASTER.gain.cancelScheduledValues(t); } catch (e1) {}
      MASTER.gain.setValueAtTime(Math.max(0.0001, MASTER.gain.value), t);
      MASTER.gain.linearRampToValueAtTime(0.0001, t + 0.08);
      setTimeout(function () {
        try {
          var a2 = actx(); var t2 = a2.currentTime;
          MASTER.gain.cancelScheduledValues(t2);
          MASTER.gain.setValueAtTime(0.0001, t2);
          MASTER.gain.linearRampToValueAtTime(1.0, t2 + 0.03);
        } catch (e2) {}
        if (cb) cb();
      }, dur);
    } catch (e) { if (cb) cb(); }
  }

  // ---------- 8. 事件 ----------
  // 纯低频重击：只有次低频下坠（跳脸配套，无白噪声无啸叫——那些听起来像风声）
  function sThump() {
    var a = actx();
    if (!a || !MASTER) return;
    try {
      var t = a.currentTime;
      var o = a.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(96, t);
      o.frequency.exponentialRampToValueAtTime(27, t + 0.5);
      var g = a.createGain();
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      o.connect(g); g.connect(MASTER);
      o.start(t); o.stop(t + 0.75);
    } catch (e) {}
  }

  // 跳脸杀（lomando 式）：黑一帧 → 鬼脸干净怼满全屏 + 持续鬼叫，脸静止赖着（2.4~3.5s），期间点击彻底失效
  // 跳脸画面不加暗角不加字幕（lomando 的跳脸就是明亮的原图直接砸出来，滤镜会毁掉惊吓）
  var lastKill = 0;
  function faceKill(forcePi) {
    var fl = D.getElementById('__PPX_FL');
    if (!fl || jsLock) return;
    if (lastKill && (Date.now() - lastKill) < 9000) return;   // 全局冷却：两次跳脸至少隔9秒，任何来源都不连击
    lastKill = Date.now();
    var pi = (forcePi != null && forcePi >= 0) ? (forcePi % KPOOL.length) : ((Math.random() * KPOOL.length) | 0);   // 8张鬼脸全随机
    if (!(PPOOL[pi + 1] && PPOOL[pi + 1].complete && PPOOL[pi + 1].naturalWidth > 2)) {
      // 图未就绪（外链慢/失败）：不等网，直接回落文字帧
      fl.innerHTML = '<div class="__pxFT">不要回头</div>';
      fl.style.display = 'flex';
      try { sHit(); } catch (e5) {}
      setTimeout(function () { try { fl.style.display = 'none'; } catch (e6) {} }, 900 + Math.floor(Math.random() * 400));
      return;
    }
    jsLock = true;
    // 70ms 纯黑帧：剪辑感，一拍黑暗后脸砸出来
    fl.innerHTML = '';
    fl.style.background = '#000';
    fl.style.display = 'flex';
    setTimeout(function () {
      try {
        fl.innerHTML = '<div class="__pxFEYE __pxFK"><img src="' + KPOOL[pi] + '" alt="">'
          + '<div class="__pxFSC"></div></div>';
        // 尖叫随机变调（每次音高不同）；多为主尖叫，三成换成哭声型叫
        var mainSfx = SFX_SCREAM;   // 主叫固定尖叫（哭声只作垫层）
        try { playSfx(mainSfx, 2.4, randRate()); } catch (e7) {}
        try { sThump(); } catch (e8) {}
        // 错开一层不同音调的叫声垫底，音差制造层次
        // 哭声垫层：随机出现（约四成），不是每次都有
        if (Math.random() < 0.4) { setTimeout(function () { try { playSfx(SFX_CRY, 1.0, randRate()); } catch (e11) {} }, 260); }
      } catch (e9) {}
      setTimeout(function () {
        try { fl.style.display = 'none'; fl.style.background = ''; } catch (e10) {}
        jsLock = false;
      }, 3400 + Math.floor(Math.random() * 1200));
    }, 70);
  }

  // 眼睛短闪：不是跳脸，是「被注视」——600ms 一瞥即走，只有轻微电流声
  function eyeBlink() {
    var fl = D.getElementById('__PPX_FL');
    if (!fl || jsLock) return;
    if (!(PPOOL[0] && PPOOL[0].complete && PPOOL[0].naturalWidth > 2)) return;
    fl.innerHTML = '<div class="__pxFEYE"><img src="' + EYE_URI + '" alt="">'
      + '<div class="__pxFSC"></div><div class="__pxFVG"></div></div>';
    fl.style.display = 'flex';
    try { sStatic(0.22, 0.08); } catch (e0) {}
    setTimeout(function () { try { fl.style.display = 'none'; } catch (e) {} }, 550 + Math.floor(Math.random() * 250));
  }

  function showFlash() {
    try {
      var fl = D.getElementById('__PPX_FL');
      if (!fl) return;
      var f = pickFlash();
      if (f.eye) { eyeBlink(); }
      else if (f.face) { faceKill(); }
      else {
        fl.innerHTML = '<div class="__pxFT">' + f.t + '</div>';
        fl.style.display = 'flex';
        try { sHit(); } catch (e0) {}
        setTimeout(function () { try { fl.style.display = 'none'; } catch (e) {} }, 900 + Math.floor(Math.random() * 400));
      }
    } catch (e) {}
  }

  // 跳吓：主界面文字原地突变 → 整屏铺满同一短句（按视口实时计算，横竖屏通吃）
  function paintWall() {
    try {
      var js = D.getElementById('__PPX_JS');
      if (!js) return false;
      var w = vw(), h = vh();
      var phrase = PHRASES[(Math.random() * PHRASES.length) | 0];
      var fs = Math.max(13, Math.min(38, Math.round(w / 20)));
      var rowH = Math.round(fs * 1.6);
      var rows = Math.ceil(h / rowH) + 2;
      var perRow = Math.max(2, Math.ceil(w / (fs * phrase.length * 0.9)) + 2);
      var one = new Array(perRow + 1).join(phrase + '　');
      var html = '';
      for (var i = 0; i < rows; i++) {
        var jo = ((i % 4) - 1.5) * Math.round(fs * 0.5);
        html += '<div style="transform:translateX(' + jo + 'px);font-size:' + fs + 'px;line-height:' + rowH + 'px;">' + one + '</div>';
      }
      js.innerHTML = html;
      js.style.display = 'block';
      return true;
    } catch (e) { return false; }
  }
  function jumpscare(withRiser) {
    function fire() {
      if (!paintWall()) return;
      jsLock = true;
      try { sHit(); sStatic(0.5, 0.2); } catch (e) {}
      setTimeout(function () { try { D.getElementById('__PPX_JS').style.display = 'none'; } catch (e) {} jsLock = false; }, 1150 + Math.floor(Math.random() * 500));
    }
    if (withRiser && UNLOCKED) {
      // 死寂前置：环境音瞬间掐断，一拍真空后再砸下（比渐升更贴近模拟恐怖的剪辑）
      try { sDeadAir(900, fire); return; } catch (e) {}
    }
    fire();
  }

  function dropout() {
    try {
      var k = D.getElementById('__PPX_K');
      if (!k) return;
      k.style.background = '#000'; k.style.opacity = '0.6';
      try { sStatic(0.12, 0.13); } catch (e0) {}
      setTimeout(function () { try { k.style.opacity = '0'; } catch (e) {} }, 90);
    } catch (e) {}
  }
  function rollBar() {
    try {
      var t = D.getElementById('__PPX_ROLL');
      if (!t) return;
      t.style.top = (6 + Math.random() * 82) + '%';
      t.style.opacity = '1';
      try { sStatic(0.2, 0.07); } catch (e0) {}
      setTimeout(function () { try { t.style.opacity = '0'; } catch (e) {} }, 240);
    } catch (e) {}
  }
  function signalLoss() {
    try {
      var c = D.getElementById('__PPX_C'), nz = D.getElementById('__PPX_NZ');
      if (c) c.style.transform = 'translate(' + (Math.random() * 20 - 10).toFixed(0) + 'px,' + (Math.random() * 10 - 5).toFixed(0) + 'px) skewX(' + (Math.random() * 3 - 1.5).toFixed(1) + 'deg)';
      if (nz) nz.style.opacity = '0.3';
      try { sStatic(0.25, 0.18); } catch (e0) {}
      setTimeout(function () { try { if (c) c.style.transform = ''; if (nz) nz.style.opacity = ''; } catch (e) {} }, 250);
    } catch (e) {}
  }

  function startFx() {
    try { actx(); } catch (e) {}
    if (UNLOCKED) { audioTakeover(); }
    else {
      // 解锁发生在接管之后：第一下手势补开环境音床
      ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
        try { D.addEventListener(ev, function () { if (UNLOCKED) audioTakeover(); }, { once: true, capture: true }); } catch (e) {}
      });
    }

    // 调试钩子（生产不触发）
    try {
      if (window.__PPX_FORCE_JS) setTimeout(function () { jumpscare(false); }, 600);
      if (window.__PPX_FORCE_EYE) setTimeout(function () { eyeBlink(); }, 500);
      if (window.__PPX_FORCE_FACE) setTimeout(function () { faceKill(window.__PPX_PIDX); }, 500);
    } catch (e) {}

    // 节奏：接管瞬间已砸过一次跳脸（见 stage3），此后基线静止、事件稀少而猛烈
    var flashFirst = true;
    (function flashLoop() {
      setTimeout(function () { showFlash(); flashFirst = false; flashLoop(); }, flashFirst ? (12000 + Math.random() * 8000) : (26000 + Math.random() * 18000));
    })();
    (function jsLoop() {
      setTimeout(function () { jumpscare(true); jsLoop(); }, 30000 + Math.random() * 30000);
    })();
    (function riserLoop() {
      setTimeout(function () { if (UNLOCKED) { try { sRiser(2.4); } catch (e) {} } riserLoop(); }, 60000 + Math.random() * 50000);
    })();
    (function dropLoop() {
      setTimeout(function () { dropout(); dropLoop(); }, 12000 + Math.random() * 12000);
    })();
    (function rollLoop() {
      setTimeout(function () { rollBar(); rollLoop(); }, 22000 + Math.random() * 18000);
    })();
    (function lossLoop() {
      setTimeout(function () { signalLoss(); lossLoop(); }, 30000 + Math.random() * 25000);
    })();
    (function tinnitusLoop() {
      setTimeout(function () { if (UNLOCKED) { try { sTinnitus(); } catch (e) {} } tinnitusLoop(); }, 70000 + Math.random() * 50000);
    })();
    (function easLoop() {
      setTimeout(function () { if (UNLOCKED) { try { sEAS(0.55, 0.07); } catch (e) {} } easLoop(); }, 60000 + Math.random() * 40000);
    })();
    (function whisperLoop() {
      setTimeout(function () { whisperTick(); whisperLoop(); }, 22000 + Math.random() * 26000);
    })();
    setInterval(function () {
      try {
        if (Math.random() > 0.16) return;
        var ls = D.querySelectorAll('#' + OV + ' .__pxL');
        if (!ls || !ls.length) return;
        var n = ls[Math.floor(Math.random() * ls.length)];
        var mo = n.style.marginTop, oo = n.style.opacity;
        n.style.marginTop = ((Math.random() * 5 - 2.5) | 0) + 'px';
        n.style.opacity = '0.38';
        setTimeout(function () { try { n.style.marginTop = mo || ''; n.style.opacity = oo || ''; } catch (e) {} }, 100);
      } catch (e) {}
    }, 1100);
    try {
      D.addEventListener('keydown', function (e) { e.preventDefault(); e.stopPropagation(); }, true);
      D.addEventListener('contextmenu', function (e) { e.preventDefault(); }, true);
    } catch (e) {}
  }
})();
