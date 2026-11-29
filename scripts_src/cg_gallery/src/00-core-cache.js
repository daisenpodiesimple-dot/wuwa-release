  'use strict';

  const pWindow = window.parent || window;
  const p$ = pWindow.$ || window.$;
  const doc = pWindow.document;

  // ===== 常量 =====
  const CG_META_URL = 'https://wuwaimages.dpdns.org/cg_map.json';
  const CG_BASE = 'https://wuwaimages.dpdns.org/';
  const LS_UNLOCK = 'unlocked_cg';
  const LS_VIRTUAL = 'unlocked_cg_virtual';
  const LS_THEME = 'cg_gallery_theme';
  const GV_CONFIG = 'cg_config';
  const DB_NAME = 'wuwa_cg_cache';
  const DB_STORE = 'imgs';
  const AFF_THRESHOLD = 100;

  // ===== 内嵌 fallback 映射（离线可用）=====
    const EMBEDDED_CG_MAP = {"version":"v20261121_1356","编号上限":2,"角色":{"今汐":{"触发词":["今汐"],"形态":["默认","桃夭灼灼服饰"],"贡献人":["陆韵"]},"千咲":{"触发词":["千咲"],"形态":["默认"],"贡献人":["热心市民金先生"]},"卡提希娅":{"触发词":["卡提希娅"],"形态":["默认","芙露德莉斯形态"],"贡献人":["浮世云游"]},"女漂泊者":{"触发词":["漂泊者"],"形态":["默认"],"贡献人":["夜の東側"]},"奥古斯塔":{"触发词":["奥古斯塔"],"形态":["默认"],"贡献人":["dana5478"]},"尤诺":{"触发词":["尤诺"],"形态":["默认"],"贡献人":["陆韵"]},"弗洛洛":{"触发词":["弗洛洛"],"形态":["默认"],"贡献人":["陆韵"]},"清宵":{"触发词":["清宵"],"形态":["默认"],"贡献人":["浮世云游"]},"爱弥斯":{"触发词":["爱弥斯"],"形态":["默认"],"贡献人":["夜の東側"]},"珂莱塔":{"触发词":["珂莱塔"],"形态":["默认"],"贡献人":["浮世云游"]},"琳奈":{"触发词":["琳奈"],"形态":["默认"],"贡献人":["RiRocker"]},"秧秧":{"触发词":["秧秧"],"形态":["默认","玄翎形态"],"贡献人":["Stars Await","夜の東側","浮世云游"]},"穗穗":{"触发词":["穗穗"],"形态":["默认"],"贡献人":["浮世云游"]},"绯雪":{"触发词":["绯雪"],"形态":["默认"],"贡献人":["Stars Await"]},"赞妮":{"触发词":["赞妮"],"形态":["默认"],"贡献人":["Stars Await"]},"守岸人":{"触发词":["守岸人"],"形态":["默认"],"贡献人":["Stars Await"]},"长离":{"触发词":["长离"],"形态":["默认"],"贡献人":["Stars Await"]},"椿":{"触发词":["椿"],"形态":["默认"],"贡献人":["Stars Await"]},"菲比":{"触发词":["菲比"],"形态":["默认"],"贡献人":["Stars Await","浮世云游"]},"达妮娅":{"触发词":["达妮娅"],"形态":["默认"],"贡献人":["Stars Await","浮世云游"]},"桃祈":{"触发词":["桃祈"],"形态":["默认"],"贡献人":["Stars Await"]},"莫宁":{"触发词":["莫宁"],"形态":["默认"],"贡献人":["李梁"]},"炽霞":{"触发词":["炽霞"],"形态":["默认"],"贡献人":["Stars Await","夜の東側"]},"白芷":{"触发词":["白芷"],"形态":["默认"],"贡献人":["Stars Await","夜の東側"]},"坎特蕾拉":{"触发词":["坎特蕾拉"],"形态":["默认"],"贡献人":["Stars Await","夜の東側"]},"洛瑟菈":{"触发词":["洛瑟菈"],"形态":["默认"],"贡献人":["Stars Await","夜の東側"]},"吟霖":{"触发词":["吟霖"],"形态":["默认"],"贡献人":["Daring Tact"]},"嘉贝莉娜":{"触发词":["嘉贝莉娜"],"形态":["默认"],"贡献人":["phe_inane"]},"心":{"触发词":["心月狐","「心」"],"形态":["默认"],"贡献人":["phe_inane"]},"莉莉":{"触发词":["莉莉"],"形态":["默认"],"贡献人":["p一串"]},"卜灵":{"触发词":["卜灵"],"形态":["默认"],"贡献人":["p一串"]},"丹瑾":{"触发词":["丹瑾"],"形态":["默认"],"贡献人":["p一串"]},"安可":{"触发词":["安可"],"形态":["默认"],"贡献人":["p一串"]},"灯灯":{"触发词":["灯灯"],"形态":["默认"],"贡献人":["p一串"]},"西格莉卡":{"触发词":["西格莉卡"],"形态":["默认"],"贡献人":["p一串"]},"折枝":{"触发词":["折枝"],"形态":["默认"],"贡献人":["p一串"]},"洛可可":{"触发词":["洛可可"],"形态":["默认"],"贡献人":["p一串"]},"夏空":{"触发词":["夏空"],"形态":["默认"],"贡献人":["p一串"]},"维里奈":{"触发词":["维里奈"],"形态":["默认"],"贡献人":["p一串"]},"散华":{"触发词":["散华"],"形态":["默认"],"贡献人":["p一串"]},"釉瑚":{"触发词":["釉瑚"],"形态":["默认"],"贡献人":["p一串"]},"锁暝":{"触发词":["锁暝"],"形态":["默认"],"贡献人":["p一串"]},"露帕":{"触发词":["露帕"],"形态":["默认"],"贡献人":["p一串"]},"塞谬塞":{"触发词":["塞谬塞"],"形态":["默认"],"贡献人":[]},"格尔黛":{"触发词":["格尔黛"],"形态":["默认"],"贡献人":[]},"爱普利":{"触发词":["爱普利"],"形态":["默认"],"贡献人":[]},"安娜":{"触发词":["安娜"],"形态":["默认"],"贡献人":[]}},"场景":{"SFW":["通用","开心","得意","害羞","不爽","哭泣","生气","战斗"],"NSFW":["亲吻","脱衣服","摸胸","吮吸乳头","抱着摸小穴","掰开小穴","舔小穴","帮男方手淫","自慰","指交","口交","口交射精","乳交","素股","足交","趴在床上","即将插入","传教士体位做爱","女上位做爱","后入位","站着后入","站着抬腿后入","背后坐位做爱","躺着抬腿做爱","抱起来做爱","做爱高潮","做爱射精","事后","抱着躺床上","一起洗澡"]}};

  // ===== 状态 =====
  let cgMap = EMBEDDED_CG_MAP;
  let CG_CHARACTERS = Object.keys(EMBEDDED_CG_MAP.角色 || {});
  let curChar = null, curForm = null, curMode = 'progress', searchQuery = '', panelExpanded = false;
  let imgDB = null;
  let cgAffections = {};

  const imgMem = new Map();
  const CG_IMG_MEM_LIMIT = 30; // 内存缓存上限：超过删最旧，防止 base64 无限常驻
  function cgMemSet(url, val) {
    imgMem.set(url, val);
    while (imgMem.size > CG_IMG_MEM_LIMIT) {
      const oldest = imgMem.keys().next().value;
      if (oldest === undefined) break;
      imgMem.delete(oldest);
    }
  }
  let theme = (() => { try { return (pWindow.localStorage || window.localStorage).getItem(LS_THEME) || 'light'; } catch (e) { return 'light'; } })();

  // ===== 安全 storage / IndexedDB（iframe 环境用 parent 的）=====
  function safeLS() { try { if (pWindow.localStorage) return pWindow.localStorage; } catch (e) {} return window.localStorage; }
  function getIDB() { try { if (pWindow.indexedDB) return pWindow.indexedDB; } catch (e) {} try { if (window.indexedDB) return window.indexedDB; } catch (e) {} return null; }

  // ===== exposeGlobal（仿剧情数据库.js 四目标挂载）=====
  function exposeGlobal(name, val) {
    const targets = [typeof globalThis !== 'undefined' ? globalThis : null, window, pWindow, typeof top !== 'undefined' ? top : null];
    targets.forEach((t) => { if (t) { try { t[name] = val; } catch (e) {} } });
  }

  // ===== IndexedDB 图片缓存（仿飞讯）=====
  function openImgDB() {
    return new Promise((resolve, reject) => {
      const idb = getIDB();
      if (!idb) { reject(new Error('no IndexedDB')); return; }
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => { const db = e.target.result; if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE); };
      req.onsuccess = (e) => { imgDB = e.target.result; resolve(imgDB); };
      req.onerror = (e) => reject(e.target.error);
    });
  }
  async function getCached(url) {
    try {
      const key = cacheEpoch() + ':' + url;
      if (imgMem.has(key)) return imgMem.get(key);
      if (!imgDB) await openImgDB();
      return await new Promise((res) => {
        const tx = imgDB.transaction([DB_STORE], 'readonly');
        const rq = tx.objectStore(DB_STORE).get(key);
        rq.onsuccess = () => { const v = rq.result; if (typeof v === 'string') { cgMemSet(key, v); res(v); } else res(null); };
        rq.onerror = () => res(null);
      });
    } catch (e) { return null; }
  }
  async function fetchAndCache(url) {
    try {
      const key = cacheEpoch() + ':' + url;
      const cached = await getCached(url);
      if (cached) return cached;
      const resp = await fetch(url, { cache: 'no-cache' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const blob = await resp.blob();
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
      if (!imgDB) await openImgDB();
      await new Promise((res, rej) => { const tx = imgDB.transaction([DB_STORE], 'readwrite'); tx.objectStore(DB_STORE).put(dataUrl, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
      cgMemSet(key, dataUrl);
      return dataUrl;
    } catch (e) { return url; }
  }

  // 缓存版本戳（存 parent localStorage，跨脚本实例共享）：清缓存时 +1，所有旧缓存 key 立即失效。
  // 即使 IndexedDB 没清干净、或有残留定时器/旧实例把旧 key 写回，也不会再被命中。
  function cacheEpoch() {
    try { const v = parseInt(safeLS().getItem('CG_CACHE_EPOCH') || '0', 10); return isNaN(v) ? 0 : v; } catch (e) { return 0; }
  }
  // 清除所有图片 base64 缓存（版本戳+1 + 内存 Map + IndexedDB + 重置已显示的 dataURL）
  async function clearImgCache() {
    try { safeLS().setItem('CG_CACHE_EPOCH', String(cacheEpoch() + 1)); } catch (e) {}
    try { imgMem.clear(); } catch (e) {}
    try {
      if (!imgDB) await openImgDB();
      await new Promise((res, rej) => {
        const tx = imgDB.transaction([DB_STORE], 'readwrite');
        tx.objectStore(DB_STORE).clear();
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    } catch (e) {}
    // 重置 DOM 里已显示的 dataURL：先重置缩略图/大图，再重绘网格从远程 URL 重新加载并重新走缓存
    try {
      doc.querySelectorAll('.cg-item img[data-cg-src]').forEach((img) => {
        const u = img.dataset.cgSrc;
        if (u && !u.startsWith('data:')) img.src = u;
      });
      const vimg = doc.getElementById('cg-viewer-img');
      if (vimg) vimg.removeAttribute('src');
    } catch (e) {}
    try { render(); } catch (e) {}
    try { toastr?.success?.('图片缓存已清除', 'CG 图鉴'); } catch (e) {}
  }

  // ===== 图片 URL / 解析 =====
  function enc(p) { return encodeURIComponent(p).replace(/%2F/g, '/'); }
  function imgUrl(角色, 形态, 分类, 场景, 编号) { return CG_BASE + enc(`${角色}/${形态}/${分类}/${场景}/${编号}.webp`) + '?v=' + encodeURIComponent(cgMap.version || '0'); }
  function parseSrc(src) {
    try {
      if (!src || src.startsWith('data:')) return null;
      const u = new URL(src);
      const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean);
      const ci = parts.findIndex((p) => p === 'SFW' || p === 'NSFW');
      if (ci < 2 || parts.length < ci + 3) return null;
      return { 角色: parts[ci - 2], 形态: parts[ci - 1], 分类: parts[ci], 场景: parts[ci + 1], 编号: parseInt(parts[ci + 2], 10) || 1 };
    } catch (e) { return null; }
  }

  // ===== 作弊码：全部解锁（聊天变量 cg_cheat_unlock，与真实/虚拟解锁互不影响）=====
  // 搜索框输入 上上下下左右左右BA 显示开关；开启后 isSceneUnlocked 全部放行，
  // 不改动 unlocked_cg / unlocked_cg_virtual 数据，关闭开关立即恢复
  let cheatUnlock = false;
  function readCheatUnlock() {
    try {
      const v = (typeof getVariables === 'function') ? getVariables({ type: 'chat' }) : null;
      return !!(v && v.cg_cheat_unlock);
    } catch (e) { return false; }
  }
  async function writeCheatUnlock(on) {
    try {
      if (typeof updateVariablesWith === 'function') {
        await updateVariablesWith((v) => { v.cg_cheat_unlock = !!on; return v; }, { type: 'chat' });
      } else if (typeof insertOrAssignVariables === 'function') {
        await insertOrAssignVariables({ cg_cheat_unlock: !!on }, { type: 'chat' });
      }
    } catch (e) {}
  }

  // ===== 两级解锁：真实(unlocked_cg) 与 虚拟(unlocked_cg_virtual) 完全独立 =====
  // 存储于聊天变量（type:'chat'），随会话走：不跨聊天（非全局）、不逐楼层（非 message）
  function readUnlock(virtual) {
    try {
      const v = (typeof getVariables === 'function') ? getVariables({ type: 'chat' }) : null;
      const key = virtual ? LS_VIRTUAL : LS_UNLOCK;
      return (v && v[key] && typeof v[key] === 'object') ? v[key] : {};
    } catch (e) { return {}; }
  }
  async function writeUnlock(data, virtual) {
    try {
      const key = virtual ? LS_VIRTUAL : LS_UNLOCK;
      // 必须用 updateVariablesWith 整体替换该键：insertOrAssignVariables 是深 merge，
      // 删除的键会被旧值并回来（关闭满好感解锁时 delete 的键将无法删除）。参照飞讯的删键范式。
      if (typeof updateVariablesWith === 'function') {
        await updateVariablesWith((v) => { v[key] = data; return v; }, { type: 'chat' });
      } else if (typeof replaceVariables === 'function') {
        const vars = getVariables({ type: 'chat' }) || {};
        vars[key] = data;
        await replaceVariables(vars, { type: 'chat' });
      }
    } catch (e) {}
  }
  function uKey(角色, 形态, 分类) { return `${角色}/${形态}/${分类}`; }
  // 网格显示：真实 ∪ 虚拟（预览解锁的图也能看）；作弊码开启时全部放行
  function isSceneUnlocked(角色, 形态, 分类, 场景) {
    if (cheatUnlock) return true; // 作弊模式：全部解锁（不写任何解锁数据，关闭即恢复）
    const k = uKey(角色, 形态, 分类);
    const real = readUnlock(false), virt = readUnlock(true);
    return !!((real[k] && real[k][场景]) || (virt[k] && virt[k][场景]));
  }
  async function recordCGUnlock(src) {
    try {
      const info = parseSrc(src);
      if (!info || !cgMap.角色[info.角色]) return;
      const real = readUnlock(false);
      const k = uKey(info.角色, info.形态, info.分类);
      if (!real[k]) real[k] = {};
      if (!real[k][info.场景]) { real[k][info.场景] = true; writeUnlock(real, false); }
    } catch (e) {}
  }
  // 扫描最近 2 个 AI 楼层里的 <pic> 标签并解锁（覆盖重roll/换句：同一楼层内容变了会重新扫描）
  // 指纹按 message_id 记录（酒馆助手 ChatMessage.message_id，见 function/chat_message.d.ts）：内容没变才跳过，变了重新处理
  let cgUnlockDone = {};
  async function scanLatestForUnlocks() {
    try {
      const opts = { role: 'all', hide_state: 'all', include_swipes: false };
      const msgs = [];
      for (const r of [-1, -2]) {   // -1 最新楼层, -2 倒数第二楼层
        if (typeof getChatMessages === 'function') {
          try {
            const one = getChatMessages(r, opts)?.[0];
            if (one && one.message_id != null && !msgs.some((m) => m.message_id === one.message_id)) msgs.push(one);
          } catch (e) {}
        }
      }
      if (!msgs.length) return;
      for (const latest of msgs) {
        if (!latest || latest.role !== 'assistant') continue; // 只处理 AI 楼层
        const mid = latest.message_id;
        const content = latest.message || latest.content || latest.mes || '';
        if (!content || mid == null) continue;
        if (cgUnlockDone[mid] === content) continue; // 该楼层内容未变，跳过
        cgUnlockDone[mid] = content;
        // 【收紧】路径内禁换行、禁尖括号、限长120：思维链中孤立 <pic> 开标签无法跨段吞到正文闭合标签
        const tags = content.match(/<pic>[^\n<>]{1,120}<\/pic>/gi) || [];
        if (!tags.length) continue;
        const unlock = readUnlock(false);
        let unlockChanged = false;
        let newContent = content;
        let removedCount = 0;
        for (const tag of tags) {
          const path = String(tag).replace(/<\/?pic>/gi, '').trim();
          const info = parsePicInfoRaw(path);
          if (info && info.角色 && info.场景 && isValidPic(info)) {
            // 合法：记录解锁
            const k = uKey(info.角色, info.形态, info.分类);
            if (!unlock[k]) unlock[k] = {};
            if (!unlock[k][info.场景]) { unlock[k][info.场景] = true; unlockChanged = true; }
          } else {
            // 非法（角色/形态/场景/编号不在 cg_map，渲染必裂图）：整个 <pic> 标签从原文删除
            const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            newContent = newContent.replace(new RegExp('[ \\t]*' + escaped + '[ \\t]*(?:\\r?\\n)?', 'g'), '');
            removedCount++;
          }
        }
        cgUnlockDone[mid] = newContent || content; // 记录清理后的内容
        if (unlockChanged) await writeUnlock(unlock, false);
        if (removedCount > 0 && newContent !== content && typeof setChatMessages === 'function') {
          try {
            await setChatMessages([{ message_id: mid, message: newContent }]);
            console.log('[CG图鉴] 已从楼层 ' + mid + ' 删除 ' + removedCount + ' 个非法插图标签');
          } catch (e) { console.warn('[CG图鉴] 删除非法插图标签失败', e); }
        }
      }
      // 内存清理：指纹只保留最近 20 个楼层
      try {
        const keys = Object.keys(cgUnlockDone);
        if (keys.length > 20) {
          keys.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
          const nm = {};
          keys.slice(-20).forEach((k) => { nm[k] = cgUnlockDone[k]; });
          cgUnlockDone = nm;
        }
      } catch (e) {}
    } catch (e) {}
  }
  // 真实收集进度（不含虚拟预览，两者独立）
  function getCharStats(角色) {
    const real = readUnlock(false);
    const info = cgMap.角色[角色];
    if (!info) return { 已解锁: 0, 总数: 0 };
    let u = 0, t = 0;
    for (const 形态 of info.形态) for (const 分类 of ['SFW', 'NSFW']) {
      const scenes = cgMap.场景[分类] || [];
      t += scenes.length;
      const k = uKey(角色, 形态, 分类);
      if (real[k]) u += scenes.filter((s) => real[k][s]).length;
    }
    return { 已解锁: u, 总数: t };
  }
  // 该角色虚拟预览是否已全开
  function isPreviewOpen(角色) {
    const virt = readUnlock(true);
    const info = cgMap.角色[角色];
    if (!info) return false;
    let done = 0, t = 0;
    for (const 形态 of info.形态) for (const 分类 of ['SFW', 'NSFW']) {
      const scenes = cgMap.场景[分类] || [];
      t += scenes.length;
      const k = uKey(角色, 形态, 分类);
      if (virt[k]) done += scenes.filter((s) => virt[k][s]).length;
    }
    return t > 0 && done >= t;
  }
  function unlockAllForCharacter(角色, virtual) {
    const info = cgMap.角色[角色];
    if (!info) return 0;
    let n = 0;
    const data = readUnlock(virtual);
    for (const 形态 of info.形态) {
      for (const 分类 of ['SFW', 'NSFW']) {
        const scenes = cgMap.场景[分类] || [];
        const k = uKey(角色, 形态, 分类);
        if (!data[k]) data[k] = {};
        for (const s of scenes) if (!data[k][s]) { data[k][s] = cgMap.编号上限 || 2; n++; }
      }
    }
    if (n > 0) writeUnlock(data, virtual);
    return n;
  }
  function closePreviewForCharacter(角色) {
    const info = cgMap.角色[角色];
    if (!info) return;
    const data = readUnlock(true);
    let changed = false;
    for (const 形态 of info.形态) for (const 分类 of ['SFW', 'NSFW']) {
      const k = uKey(角色, 形态, 分类);
      if (data[k]) { delete data[k]; changed = true; }
    }
    if (changed) writeUnlock(data, true);
  }

  // ===== 角色匹配（触发词包含匹配，女漂泊者→漂泊者）=====
  function matchCGCharacter(name) {
    if (!name) return null;
    for (const [c, info] of Object.entries(cgMap.角色)) {
      const trigs = info.触发词 || [c];
      for (const t of trigs) { if (t && name.includes(t)) return c; }
    }
    return null;
  }

  // ===== 好感度（从 stat_data.羁绊列表 读取，仿创世回廊小手机）=====
  async function refreshAffections() {
    try {
      let stat = null;
      if (typeof Mvu !== 'undefined' && Mvu.getMvuData) {
        try { const m = await Mvu.getMvuData({ type: 'message', message_id: -1 }); stat = m && m.stat_data; } catch (e) {}
      }
      if (!stat && typeof getVariables === 'function') {
        try { const v = await getVariables({ type: 'message', message_id: -1 }); stat = v && v.stat_data; } catch (e) {}
      }
      if (!stat) return;
      const next = {};
      // 好感度主来源：stat_data.女性角色（状态栏牵绊页数据）；兜底：羁绊列表
      for (const src of [stat.女性角色, stat.羁绊列表]) {
        if (!src || typeof src !== 'object') continue;
        for (const [k, v] of Object.entries(src)) {
          const m = matchCGCharacter(k);
          if (m && v && v.好感度 != null && next[m] === undefined) {
            const n = Number(v.好感度);
            if (!isNaN(n)) next[m] = n;
          }
        }
      }
      cgAffections = next;
    } catch (e) {}
  }
  function getAffection(角色) { return cgAffections[角色] || 0; }

  // ===== 写 stat_data.插图系统（世界书 EJS 读取）=====
  async function syncCgToVariables() {
    try {
      if (typeof Mvu === 'undefined' || !Mvu.getMvuData) return;
      const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
      if (!mvuData || typeof mvuData !== 'object') return;
      if (!mvuData.stat_data || typeof mvuData.stat_data !== 'object') mvuData.stat_data = {};
      mvuData.stat_data.插图系统 = cgMap;
      await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    } catch (e) { console.warn('[CG图鉴] 写入 stat_data.插图系统 失败', e); }
  }

  // ===== 全局配置（cg_config 全局变量：地图 + 白天黑夜 合一，fallback 用全局变量旧版）=====
  function readGlobalConfig() {
    try {
      const v = (typeof getVariables === 'function') ? getVariables({ type: 'global' }) : null;
      const cfg = v && v[GV_CONFIG];
      if (cfg && typeof cfg === 'object' && cfg.角色 && cfg.场景 && Object.keys(cfg.角色).length > 0) return cfg;
    } catch (e) {}
    return null;
  }
  async function writeGlobalConfig(map, themeVal) {
    try {
      const data = {
        version: (map && map.version) || '',
        编号上限: (map && map.编号上限) || 2,
        角色: (map && map.角色) || {},
        场景: (map && map.场景) || { SFW: [], NSFW: [] },
        theme: themeVal || 'light',
      };
      // 用 updateVariablesWith 整体替换该键，避免 insertOrAssignVariables 深 merge 残留旧键
      if (typeof updateVariablesWith === 'function') {
        await updateVariablesWith((v) => { v[GV_CONFIG] = data; return v; }, { type: 'global' });
      } else if (typeof insertOrAssignVariables === 'function') {
        await insertOrAssignVariables({ [GV_CONFIG]: data }, { type: 'global' });
      } else if (typeof replaceVariables === 'function') {
        const vars = getVariables({ type: 'global' }) || {};
        vars[GV_CONFIG] = data;
        await replaceVariables(vars, { type: 'global' });
      }
    } catch (e) {}
  }
  async function applyRemoteCgMap(data) {
    cgMap = data;
    CG_CHARACTERS = Object.keys(data.角色);
    exposeGlobal('__CG_CHARACTERS__', CG_CHARACTERS);
    await syncCgToVariables();
    await writeGlobalConfig(cgMap, theme);
    if (doc.querySelector('.cg-phone')) render();
  }
  function applyThemeToOverlay() {
    try {
      const ov = doc.getElementById('cg-phone');
      if (!ov) return;
      ov.setAttribute('data-theme', theme);
      const shEl = doc.querySelector('.cg-shell'); if (shEl) shEl.setAttribute('data-theme', theme);
      const ic = doc.getElementById('cg-theme-icon');
      if (ic) ic.className = 'fa-solid ' + (theme === 'dark' ? 'fa-moon' : 'fa-sun');
      const sw = doc.getElementById('cg-theme-switch');
      if (sw) sw.checked = (theme === 'dark');
    } catch (e) {}
  }
  async function initConfig() {
    try {
      const saved = readGlobalConfig();
      if (saved && saved.角色 && saved.场景) {
        cgMap = { version: saved.version, 编号上限: saved.编号上限 || 2, 角色: saved.角色, 场景: saved.场景 };
        CG_CHARACTERS = Object.keys(cgMap.角色);
        if (saved.theme) theme = saved.theme;
        exposeGlobal('__CG_CHARACTERS__', CG_CHARACTERS);
      } else {
        // 第一次启动：把初始默认配置直接写进全局变量，作为 fallback
        await writeGlobalConfig(cgMap, theme);
      }
      applyThemeToOverlay();
    } catch (e) {}
  }

  // ===== 规范化深比较（修复：JSON.stringify 对键顺序敏感，相同配置可能误判为更新）
  // 对象键无序比较；数组保序（场景数组顺序是显示顺序，属于语义，必须一致）=====
  function cgMapEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) return false;
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!cgMapEqual(a[i], b[i])) return false;
      return true;
    }
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!cgMapEqual(a[k], b[k])) return false;
    }
    return true;
  }

  // ===== 拉取远程映射（实时）=====
  async function fetchCgMap() {
    try {
      const r = await fetch(CG_META_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      if (data && data.角色 && data.场景) {
        const changed = !cgMapEqual(data, cgMap);
        if (changed) {
          const oldV = cgMap.version || '-';
          await applyRemoteCgMap(data);
          try { toastr?.success?.('CG 图鉴配置已自动更新：v' + oldV + ' → v' + (data.version || '-'), 'CG 图鉴'); } catch (e) {}
        }
      }
    } catch (e) { console.warn('[CG图鉴] 远程映射拉取失败，使用全局变量/内嵌数据', e); }
  }

  // ===== 检查更新（header 循环箭头按钮）=====
  async function checkForUpdates() {
    const btn = doc.getElementById('cg-check-update');
    if (btn) btn.classList.add('cg-updating');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000); // 链接不上等超时（8s）
      let r;
      try { r = await fetch(CG_META_URL + '?t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal }); }
      finally { clearTimeout(timer); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      if (!(data && data.角色 && data.场景)) throw new Error('bad data');
      if (cgMapEqual(data, cgMap)) {
        try { toastr?.info?.('无更新（当前 v' + (cgMap.version || '-') + '）', 'CG 图鉴'); } catch (e) {}
      } else {
        const oldV = cgMap.version || '-';
        await applyRemoteCgMap(data);
        try { toastr?.success?.('检测到更新，已同步 v' + oldV + ' → v' + (data.version || '-'), 'CG 图鉴'); } catch (e) {}
      }
    } catch (e) {
      try { toastr?.error?.('无法连接更新服务器，请稍后重试', 'CG 图鉴'); } catch (err) {}
    } finally {
      if (btn) btn.classList.remove('cg-updating');
    }
  }

