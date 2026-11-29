  // ===== 正则图卡交互（parent 文档内）=====
  async function cgImgOnLoad(img) {
    try { const src = img && img.dataset ? img.dataset.cgSrc : null; if (src) recordCGUnlock(src); } catch (e) {}
    try { const src = img && img.dataset ? img.dataset.cgSrc : null; if (src && !src.startsWith('data:')) fetchAndCache(src); } catch (e) {}
  }
  async function cgSwitchImg(btn) {
    const card = btn && btn.closest ? btn.closest('.cg-card') : null;
    if (!card) return;
    const img = card.querySelector('img[data-cg-src]');
    if (!img) return;
    const info = parseSrc(img.dataset.cgSrc);
    if (!info) return;
    const max = cgMap.编号上限 || 2;
    let n = 1;
    if (max > 1) { do { n = 1 + Math.floor(Math.random() * max); } while (n === info.编号); }
    const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
    img.dataset.cgSrc = url;
    const cached = await getCached(url);
    img.src = cached || url;
    if (!cached) { try { fetchAndCache(url); } catch (e) {} }
  }
  function openCGFull(img) {
    const src = img && img.dataset ? (img.dataset.cgSrc || img.src) : (img && img.src);
    showViewer(src);
  }

  // ===== 卡片事件直绑 =====
  // 渲染正则的卡片由 ST 的 marked/DOMPurify 处理：div 会保留，但内联 onclick 会被 DOMPurify 剥掉。
  // 所以卡片进 DOM 后由脚本直接给按钮/图片 addEventListener，绕开剥事件问题
  function bindCardHandlers() {
    try {
      const cards = doc.querySelectorAll('.cg-card');
      for (const card of cards) {
        card.querySelectorAll('.cg-card-open').forEach((b) => {
          if (b.dataset.cgBound) return;
          b.dataset.cgBound = '1';
          b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCGGallery(); });
        });
        card.querySelectorAll('.cg-card-switch').forEach((b) => {
          if (b.dataset.cgBound) return;
          b.dataset.cgBound = '1';
          b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); cgSwitchImg(b); });
        });
        card.querySelectorAll('img[data-cg-src]').forEach((img) => {
          if (img.dataset.cgBound) return;
          img.dataset.cgBound = '1';
          img.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCGFull(img); });
          img.addEventListener('load', () => cgImgOnLoad(img));
          if (img.complete) cgImgOnLoad(img);
          // 自愈：ST 若没解析 {{roll:..}}，URL 里会残留花括号导致 404，重新挑一张
          const src = img.dataset.cgSrc || img.src;
          if (src && src.includes('{{')) {
            const info = parseSrc(src);
            if (info) {
              const max = cgMap.编号上限 || 2;
              const n = 1 + Math.floor(Math.random() * max);
              const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
              img.dataset.cgSrc = url;
              img.src = url;
            }
          }
        });
      }
    } catch (e) {}
  }

  // ===== 缓存优先扫描 =====
  async function scanCache() {
    try {
      const imgs = doc.querySelectorAll('.cg-card img[data-cg-src]');
      for (const img of imgs) {
        const url = img.dataset.cgSrc;
        if (!url || url.startsWith('data:')) continue;
        cgImgOnLoad(img);
        const cached = await getCached(url);
        if (cached && img.src !== cached) img.src = cached;
      }
    } catch (e) {}
  }
  function initCacheObserver() {
    try {
      const MO = pWindow.MutationObserver || window.MutationObserver;
      if (MO) new MO(() => { scanCache(); bindCardHandlers(); }).observe(doc.body, { childList: true, subtree: true });
    } catch (e) {}
    setTimeout(() => { scanCache(); bindCardHandlers(); }, 1200);
    setInterval(() => { scanCache(); bindCardHandlers(); }, 10000);
  }

  // ===== 正则图卡事件委托 =====
  // ST 的 DOMPurify 会剥掉消息里的内联 onclick/onload，所以卡片上的交互一律用委托挂在 parent 文档上
  function initCardEvents() {
    // 先解绑旧实例的委托（切换聊天后旧脚本实例的 document 级委托会残留并堆叠，读到旧聊天数据）
    try { p$(doc).off('click', '.cg-card-open'); } catch (e) {}
    try { p$(doc).off('click', '.cg-card-switch'); } catch (e) {}
    try { p$(doc).off('click', '.cg-card img'); } catch (e) {}
    try { p$(doc).on('click', '.cg-card-open', function (e) { e.preventDefault(); e.stopPropagation(); openCGGallery(); }); } catch (e) {}
    try { p$(doc).on('click', '.cg-card-switch', function (e) { e.preventDefault(); e.stopPropagation(); cgSwitchImg(this); }); } catch (e) {}
    try { p$(doc).on('click', '.cg-card img', function (e) { e.preventDefault(); e.stopPropagation(); openCGFull(this); }); } catch (e) {}
    // load 事件不冒泡，用捕获阶段监听：记录解锁 + 填充缓存
    try {
      doc.addEventListener('load', function (e) {
        const t = e.target;
        if (t && t.tagName === 'IMG' && t.closest && t.closest('.cg-card') && t.dataset && t.dataset.cgSrc) cgImgOnLoad(t);
      }, true);
    } catch (e) {}
  }

  // ===== 消息内插图卡渲染（JS 直接替换 <pic>，参考创世回廊 processMessageImages）=====
  // ST 的 marked 会把 <pic>...</pic> 当作原始 HTML 元素渲染（普通 markdown 消息，不是整页 HTML），
  // 所以主路径是找 pic 元素；若被转义成纯文本则走文本节点兜底
  // 编号段可能带酒馆宏 {{roll:N}}（世界书注入后通常已被宏引擎替换成数字，这里兜底随机）
  function parseRollMacro(s) {
    const rm = /^{{roll:(\d+)}}$/i.exec(String(s == null ? '' : s).trim());
    if (rm) { const m = parseInt(rm[1], 10); if (m >= 1) return 1 + Math.floor(Math.random() * m); }
    return parseInt(s, 10);
  }
  function picCardInfo(path) {
    const parts = String(path || '').split('/').map((p) => p.trim());
    const info = {
      角色: parts[0] || '',
      形态: parts[1] || '默认',
      分类: (parts[2] || 'SFW').toUpperCase(),
      场景: parts[3] || '',
      编号: parseRollMacro(parts[4]),
    };
    if (!['SFW', 'NSFW'].includes(info.分类)) info.分类 = 'SFW';
    const max = cgMap.编号上限 || 2;
    if (!info.编号 || info.编号 < 1 || info.编号 > max) info.编号 = 1;
    return info;
  }
  // 原始解析（不做修正/兜底，用于严格校验合法性）
  function parsePicInfoRaw(path) {
    const parts = String(path || '').split('/').map((p) => p.trim());
    let n = parseInt(parts[4], 10);
    if (isNaN(n)) { const rm = /^{{roll:(\d+)}}$/i.exec(parts[4] || ''); if (rm) n = parseInt(rm[1], 10); }
    return { 角色: parts[0] || '', 形态: parts[1] || '', 分类: (parts[2] || '').toUpperCase(), 场景: parts[3] || '', 编号: n };
  }
  // 校验 <pic> 是否指向真实存在的插图：角色/形态/分类/场景/编号全部来自 cg_map，否则 URL 404 渲染裂图
  function isValidPic(info) {
    try {
      if (!info || !info.角色) return false;
      const c = cgMap.角色[info.角色];
      if (!c) return false;
      if (!(c.形态 || []).includes(info.形态)) return false;
      if (info.分类 !== 'SFW' && info.分类 !== 'NSFW') return false;
      if (!(cgMap.场景[info.分类] || []).includes(info.场景)) return false;
      const max = cgMap.编号上限 || 2;
      if (!info.编号 || info.编号 < 1 || info.编号 > max) return false;
      return true;
    } catch (e) { return false; }
  }
  function picCardHtml(path) {
    const info = picCardInfo(path);
    const url = imgUrl(info.角色, info.形态, info.分类, info.场景, info.编号);
    return `<div class="cg-card">
  <div class="cg-card-bar">
    <span class="cg-card-label"><i class="fa-solid fa-image"></i> 插图</span>
    <span class="cg-card-spacer"></span>
    <button class="cg-card-open" title="打开图鉴"><i class="fa-solid fa-images"></i> 图鉴</button>
    <button class="cg-card-switch" title="切换"><i class="fa-solid fa-arrows-rotate"></i></button>
  </div>
  <img src="${esc(url)}" data-cg-src="${esc(url)}" loading="lazy">
</div>`;
  }
  function buildCardEl(path) {
    const cardEl = doc.createElement('div');
    cardEl.innerHTML = picCardHtml(path);
    cardEl.querySelectorAll('.cg-card-open').forEach((b) => { b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCGGallery(); }); });
    cardEl.querySelectorAll('.cg-card-switch').forEach((b) => { b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); cgSwitchImg(b); }); });
    cardEl.querySelectorAll('.cg-card img').forEach((img) => {
      img.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCGFull(img); });
      img.addEventListener('load', () => cgImgOnLoad(img));
      if (img.complete) cgImgOnLoad(img);
    });
    return cardEl;
  }
  function renderPicCards() {
    try {
      // 主路径：marked 把 <pic> 解析成了元素（ST 允许原始 HTML 透传）
      const pics = doc.querySelectorAll('pic');
      pics.forEach((el) => {
        const path = (el.textContent || '').trim();
        const card = buildCardEl(path);
        if (el.parentNode) el.parentNode.replaceChild(card, el);
      });
      // 兜底：若 ST 把标签转义成了纯文本 <pic>...</pic>
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          return (n.nodeValue && /<pic>[\s\S]*?<\/pic>/i.test(n.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        },
      });
      const targets = [];
      while (walker.nextNode()) targets.push(walker.currentNode);
      for (const node of targets) {
        const frag = doc.createDocumentFragment();
        const parts = node.nodeValue.split(/(<pic>[\s\S]*?<\/pic>)/gi);
        for (const part of parts) {
          const m = /^<pic>([\s\S]*?)<\/pic>$/i.exec(part);
          if (m) frag.appendChild(buildCardEl(m[1]));
          else if (part) frag.appendChild(doc.createTextNode(part));
        }
        if (node.parentNode) node.parentNode.replaceChild(frag, node);
      }
    } catch (e) {}
  }
  function initPicObserver() {
    let timer = null;
    try {
      const MO = pWindow.MutationObserver || window.MutationObserver;
      if (MO) new MO(() => { if (timer) clearTimeout(timer); timer = setTimeout(() => { renderPicCards(); bindCardHandlers(); }, 300); }).observe(doc.body, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
    setTimeout(() => { renderPicCards(); bindCardHandlers(); }, 800);
    setInterval(() => { renderPicCards(); bindCardHandlers(); }, 5000);
  }

