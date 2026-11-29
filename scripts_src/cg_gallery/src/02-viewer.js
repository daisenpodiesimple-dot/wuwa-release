  // ===== 全屏查看器（线性序列 + 滚轮/滑动/键盘翻图 + 双击缩放/拖拽平移）=====
  // 打开后把当前角色/形态/分类下所有已解锁场景的图按（场景顺序 → 编号）排成线性序列，
  // 鼠标滚轮、手机左右滑、键盘 ←/→ 都在序列里翻图，跨场景自动衔接。
  let cgViewerList = [];   // 当前线性序列：[{ 场景, 编号 }]
  let cgViewerPos = 0;     // 当前位置
  let cgZoom = 1;          // 缩放倍数（1 = 适应屏幕）
  let cgPanX = 0, cgPanY = 0; // 放大后的平移偏移
  let cgViewerBlobUrl = null;  // 当前大图 blob URL，切换/关闭时回收
  let viewerAbort = null;      // 当前大图 fetch 的 AbortController，切图/关闭时中止在途下载
  const CG_ZOOM_MAX = 4;

  // 构建线性序列：已解锁场景（未解锁跳过）按顺序展开 1..编号上限
  function cgViewerBuildList(info) {
    // SFW 在前、NSFW 在后，跨分类排成一条线性序列连续翻图
    const max = cgMap.编号上限 || 2;
    const list = [];
    for (const cat of ['SFW', 'NSFW']) {
      const scenes = (cgMap.场景 && cgMap.场景[cat]) || [];
      for (const scene of scenes) {
        if (!isSceneUnlocked(info.角色, info.形态, cat, scene)) continue;
        for (let n = 1; n <= max; n++) list.push({ 场景: scene, 编号: n, 分类: cat });
      }
    }
    return list;
  }
  function cgViewerCur() {
    const overlay = doc.getElementById('cg-viewer');
    if (!overlay || !overlay.dataset.info) return null;
    try { return JSON.parse(overlay.dataset.info); } catch (e) { return null; }
  }
  function cgViewerApplyTransform() {
    const img = doc.getElementById('cg-viewer-img');
    if (!img) return;
    img.style.transform = 'translate(' + cgPanX + 'px,' + cgPanY + 'px) scale(' + cgZoom + ')';
  }
  // 重置缩放/平移（缩回适应屏幕）
  function cgViewerResetZoom() {
    cgZoom = 1; cgPanX = 0; cgPanY = 0;
    const img = doc.getElementById('cg-viewer-img');
    if (img) { img.style.transform = 'translate(0,0) scale(1)'; img.style.cursor = 'zoom-in'; }
  }
  // 设置缩放倍数（居中缩放）
  function cgViewerSetZoom(z) {
    const img = doc.getElementById('cg-viewer-img');
    if (!img) return;
    z = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
    if (z === 1) { cgViewerResetZoom(); return; }
    cgZoom = z; cgPanX = 0; cgPanY = 0;
    img.style.transition = 'transform .18s ease';
    img.style.cursor = 'grab';
    cgViewerApplyTransform();
    setTimeout(function () { if (img) img.style.transition = 'none'; }, 200);
  }
  // 以指定屏幕点为中心缩放（双指捏合用；保证手指中点下方的图片内容位置不变）
  function cgViewerZoomAt(z, mx, my) {
    const img = doc.getElementById('cg-viewer-img');
    const overlay = doc.getElementById('cg-viewer');
    if (!img || !overlay) return;
    z = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
    if (z === 1) { cgViewerResetZoom(); return; }
    const r0 = img.getBoundingClientRect();
    const relX = r0.width ? (mx - r0.left) / r0.width : 0.5;
    const relY = r0.height ? (my - r0.top) / r0.height : 0.5;
    cgZoom = z; cgPanX = 0; cgPanY = 0;
    img.style.transition = 'none';
    cgViewerApplyTransform();
    const r1 = img.getBoundingClientRect();
    cgPanX = (mx - relX * r1.width) - r1.left;
    cgPanY = (my - relY * r1.height) - r1.top;
    const maxX = Math.max(0, (r1.width - overlay.clientWidth) / 2);
    const maxY = Math.max(0, (r1.height - overlay.clientHeight) / 2);
    cgPanX = Math.max(-maxX, Math.min(maxX, cgPanX));
    cgPanY = Math.max(-maxY, Math.min(maxY, cgPanY));
    cgViewerApplyTransform();
    img.style.cursor = 'grab';
  }
  // 放大后平移（自动夹在图片范围内）
  function cgViewerPan(dx, dy) {
    const img = doc.getElementById('cg-viewer-img');
    const overlay = doc.getElementById('cg-viewer');
    if (!img || !overlay || cgZoom <= 1) return;
    const r = img.getBoundingClientRect();
    const maxX = Math.max(0, (r.width - overlay.clientWidth) / 2);
    const maxY = Math.max(0, (r.height - overlay.clientHeight) / 2);
    cgPanX = Math.max(-maxX, Math.min(maxX, cgPanX + dx));
    cgPanY = Math.max(-maxY, Math.min(maxY, cgPanY + dy));
    cgViewerApplyTransform();
  }
  // 显示序列中当前位置的图
  async function cgViewerShowPos() {
    const overlay = doc.getElementById('cg-viewer');
    const img = doc.getElementById('cg-viewer-img');
    const info = cgViewerCur();
    const item = cgViewerList[cgViewerPos];
    if (!overlay || !img || !info || !item) return;
    info.场景 = item.场景;
    info.编号 = item.编号;
    if (item.分类) info.分类 = item.分类;
    overlay.dataset.info = JSON.stringify(info);
    const max = cgMap.编号上限 || 2;
    const url = imgUrl(info.角色, info.形态, info.分类, item.场景, item.编号);
    const seq = (overlay._cgSeq = (overlay._cgSeq || 0) + 1); // 防快速翻图时旧请求覆盖新图
    // 停掉上一个还在下载的请求：省流量/内存，也避免旧请求的进度回写污染新图进度环
    if (viewerAbort) { try { viewerAbort.abort(); } catch (e) {} viewerAbort = null; }
    const abort = new AbortController();
    viewerAbort = abort;
    const cached = await getCached(url);
    if (seq !== overlay._cgSeq) return;
    const loading = doc.getElementById('cg-v-loading');
    const spinner = loading ? loading.querySelector('.cg-v-spinner') : null;
    const loadText = loading ? loading.querySelector('.cg-v-loading-text') : null;
    if (cached) {
      // 缓存命中：秒显，不打扰；旧 blob URL 现在才回收（老图已被替换）
      if (cgViewerBlobUrl) { try { URL.revokeObjectURL(cgViewerBlobUrl); } catch (e) {} cgViewerBlobUrl = null; }
      if (loading) loading.classList.remove('show');
      img.onload = null; img.onerror = null;
      img.src = cached;
    } else {
      if (loading) {
        // 遮罩只盖图片区域，不遮底部导航/关闭按钮：位置对齐当前图片矩形
        try {
          const r = img.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            loading.style.left = r.left + 'px';
            loading.style.top = r.top + 'px';
            loading.style.width = r.width + 'px';
            loading.style.height = r.height + 'px';
          }
        } catch (e) {}
        loading.classList.add('show');
      }
      // fetch 流式加载：进度环实时高亮 + 百分比文字
      const setPct = (pp) => {
        if (seq !== overlay._cgSeq) return; // 本图已被切走：过期进度不再回写
        const pct = Math.max(0, Math.min(1, pp));
        if (spinner) spinner.style.background = 'conic-gradient(#fbbf24 ' + (pct * 100) + '%, rgba(255,255,255,.16) 0)';
        if (loadText) loadText.textContent = '加载中 ' + Math.round(pct * 100) + '%';
      };
      setPct(0);
      cgLoadImgWithProgress(url, setPct, (blobUrl, blob) => {
        if (seq !== overlay._cgSeq) { if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} } return; }
        if (loading) loading.classList.remove('show');
        if (blobUrl && blob) {
          // 新图 src 就位，旧 blob URL 现在才回收
          if (cgViewerBlobUrl) { try { URL.revokeObjectURL(cgViewerBlobUrl); } catch (e) {} cgViewerBlobUrl = null; }
          cgViewerBlobUrl = blobUrl;
          img.src = blobUrl;
          // blob 解码失败兜底：换原生 URL 加载（正常情况不会触发）
          img.onerror = () => {
            if (seq !== overlay._cgSeq) return;
            if (cgViewerBlobUrl === blobUrl) cgViewerBlobUrl = null;
            try { URL.revokeObjectURL(blobUrl); } catch (e) {}
            if (img) img.src = url;
            try { fetchAndCache(url); } catch (e) {}
          };
          try { cacheBlobData(url, blob); } catch (e) {} // 写缓存（内存立即 + IDB），下次秒显
        } else {
          // fetch 失败兜底：原生加载（无进度，但保证能出图）
          if (cgViewerBlobUrl) { try { URL.revokeObjectURL(cgViewerBlobUrl); } catch (e) {} cgViewerBlobUrl = null; }
          img.src = url;
          const onDone = () => { if (seq === overlay._cgSeq) { if (loading) loading.classList.remove('show'); } };
          img.onload = onDone;
          img.onerror = onDone;
          try { fetchAndCache(url); } catch (e) {}
        }
      }, abort.signal);
    }
    doc.getElementById('cg-v-scene-name').textContent = item.场景 + ' · 图 ' + item.编号 + '/' + max + '（' + info.分类 + '）';
    doc.getElementById('cg-v-idx').textContent = (cgViewerPos + 1) + '/' + cgViewerList.length;
    cgViewerPreloadNext(); // 后台预加载下一张，切过去直接秒显
  }
  // 序列内翻图：dir = ±1，到头循环
  function cgViewerStep(dir) {
    if (!cgViewerList.length) return;
    cgViewerPos = (cgViewerPos + dir + cgViewerList.length) % cgViewerList.length;
    cgViewerResetZoom();
    cgViewerShowPos();
  }
  // 跳到 dir 方向的下一个场景（该场景首图）
  function cgViewerJumpScene(dir) {
    if (!cgViewerList.length) return;
    const curScene = cgViewerList[cgViewerPos].场景;
    const len = cgViewerList.length;
    for (let step = 1; step < len; step++) {
      const idx = (cgViewerPos + dir * step + len) % len;
      if (cgViewerList[idx].场景 !== curScene) {
        cgViewerPos = idx;
        cgViewerResetZoom();
        cgViewerShowPos();
        return;
      }
    }
  }
  // 带进度的图片加载：fetch 流式读字节，onProgress(pct 0~1)，完成后 onDone(blobUrl, blob)
  async function cgLoadImgWithProgress(url, onProgress, onDone, signal) {
    let blobUrl = null;
    try {
      // 加 cb 参数（每次清缓存 epoch+1 后 URL 变化），强制浏览器 HTTP 缓存 + Cloudflare CDN 缓存都 MISS，回源拿最新图
      const cbUrl = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + cacheEpoch();
      const res = await fetch(cbUrl, { signal, cache: 'reload' });
      if (!res.ok || !res.body) { onDone(null, null); return; }
      const total = parseInt(res.headers.get('content-length') || '0', 10) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); received += value.length; }
        if (total > 0 && onProgress) onProgress(Math.min(received / total, 1));
      }
      // MIME 必须是真的图片类型，否则 blob URL 无法被 <img> 解码显示（会出现跑满但出不来图的情况）
      const ctype = res.headers.get('content-type') || '';
      const type = /^image\//i.test(ctype) ? ctype : 'image/webp';
      const blob = new Blob(chunks, { type });
      blobUrl = URL.createObjectURL(blob);
      if (onProgress) onProgress(1);
      onDone(blobUrl, blob);
    } catch (e) { if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e2) {} } onDone(null, null); }
  }
  // 预加载：后台把 url 下好写进缓存（不显示进度、不干扰当前图），已缓存则跳过。用 cb 参数绕过浏览器/CDN 缓存，保证拿到最新图。
  async function cgViewerPreload(url) {
    try {
      const cached = await getCached(url);
      if (cached) return;
      const cbUrl = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + cacheEpoch();
      const resp = await fetch(cbUrl, { cache: 'reload' });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
      if (!imgDB) await openImgDB();
      const key = cacheEpoch() + ':' + url;
      await new Promise((res) => { const tx = imgDB.transaction([DB_STORE], 'readwrite'); tx.objectStore(DB_STORE).put(dataUrl, key); tx.oncomplete = () => res(); tx.onerror = () => res(); });
      cgMemSet(key, dataUrl);
    } catch (e) {}
  }
  // 预加载序列里当前位置的后两张（到头循环回前面；已缓存的那张由 cgViewerPreload 内部 getCached 命中自动跳过，不重复下载）
  function cgViewerPreloadNext() {
    const info = cgViewerCur();
    if (!info) return;
    const len = cgViewerList.length;
    for (let i = 1; i <= 2; i++) {
      const item = cgViewerList[(cgViewerPos + i) % len];
      if (!item) continue;
      const url = imgUrl(info.角色, info.形态, info.分类, item.场景, item.编号);
      cgViewerPreload(url);
    }
  }
  // 把已加载的 blob 以 dataURL 写入缓存：先写内存 Map（getCached 立即命中，避免来回翻图重复下载），再写 IndexedDB 持久化。
  // 直接用 blob 对象而非 blob URL：切图后 blob URL 会被回收，fetch(blobUrl) 失败会导致缓存静默丢失、反复重下。
  function cacheBlobData(url, blob) {
    const key = cacheEpoch() + ':' + url; // 捕获当前版本戳，写回只写本版本 key
    try {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          if (typeof reader.result !== 'string') return;
          cgMemSet(key, reader.result); // 内存缓存先生效，getCached 下次直接秒显
          const doPut = () => {
            try {
              const tx = imgDB.transaction(DB_STORE, 'readwrite');
              tx.objectStore(DB_STORE).put(reader.result, key);
            } catch (e) {}
          };
          if (imgDB) doPut();
          else openImgDB().then(() => { try { doPut(); } catch (e) {} }).catch(() => {});
        } catch (e) {}
      };
      reader.readAsDataURL(blob);
    } catch (e) {}
  }
  function showViewer(src) {
    let overlay = doc.getElementById('cg-viewer');
    if (!overlay) {
      overlay = doc.createElement('div');
      overlay.id = 'cg-viewer';
      overlay.innerHTML = '<img id="cg-viewer-img" alt=""><div id="cg-v-scene-name"></div><div class="cg-v-nav"><button id="cg-v-scene-prev" title="上一场景"><i class="fa-solid fa-angles-left"></i></button><button id="cg-v-zoom-out" class="cg-v-zoom-btn" title="缩小"><i class="fa-solid fa-magnifying-glass-minus"></i></button><button id="cg-v-prev" title="上一张"><i class="fa-solid fa-chevron-left"></i></button><span id="cg-v-idx">1/2</span><button id="cg-v-next" title="下一张"><i class="fa-solid fa-chevron-right"></i></button><button id="cg-v-zoom-in" class="cg-v-zoom-btn" title="放大"><i class="fa-solid fa-magnifying-glass-plus"></i></button><button id="cg-v-zoom-reset" class="cg-v-zoom-btn" title="还原缩放"><i class="fa-solid fa-rotate"></i></button><button id="cg-v-scene-next" title="下一场景"><i class="fa-solid fa-angles-right"></i></button></div><div id="cg-v-loading"><div class="cg-v-loading-mask"></div><div class="cg-v-loading-pill"><span class="cg-v-spinner"></span><span class="cg-v-loading-text">加载中…</span></div></div><button id="cg-v-close"><i class="fa-solid fa-xmark"></i></button>';
      doc.body.appendChild(overlay);
      const img = doc.getElementById('cg-viewer-img');
      // 关闭：点背景 / ✕ / Esc
      p$(overlay).on('click', (e) => {
        if (e.target === overlay || e.target.id === 'cg-v-close') {
          overlay.classList.remove('open');
          cgViewerResetZoom();
          overlay._cgSeq = (overlay._cgSeq || 0) + 1; // 作废所有在途请求（含进度回写）
          if (viewerAbort) { try { viewerAbort.abort(); } catch (e) {} viewerAbort = null; }
          const lv = doc.getElementById('cg-v-loading'); if (lv) lv.classList.remove('show');
          if (cgViewerBlobUrl) { try { URL.revokeObjectURL(cgViewerBlobUrl); } catch (e) {} cgViewerBlobUrl = null; }
        }
      });
      // 导航按钮
      p$(doc.getElementById('cg-v-prev')).on('click', () => cgViewerStep(-1));
      p$(doc.getElementById('cg-v-next')).on('click', () => cgViewerStep(1));
      p$(doc.getElementById('cg-v-scene-prev')).on('click', () => cgViewerJumpScene(-1));
      p$(doc.getElementById('cg-v-scene-next')).on('click', () => cgViewerJumpScene(1));
      // 缩放按钮
      p$(doc.getElementById('cg-v-zoom-in')).on('click', () => cgViewerSetZoom(cgZoom + 0.5));
      p$(doc.getElementById('cg-v-zoom-out')).on('click', () => cgViewerSetZoom(cgZoom - 0.5));
      p$(doc.getElementById('cg-v-zoom-reset')).on('click', () => cgViewerResetZoom());
      // 鼠标滚轮翻图（防抖，阻止页面滚动）
      overlay.addEventListener('wheel', (e) => {
        if (!overlay.classList.contains('open')) return;
        e.preventDefault();
        const now = Date.now();
        if (now - (overlay._cgWheelT || 0) < 260) return;
        overlay._cgWheelT = now;
        cgViewerStep(e.deltaY > 0 ? 1 : -1);
      }, { passive: false });
      // 手机：单指左滑下一张 / 右滑上一张；放大后单指拖拽平移；双指捏合缩放（以两指中点为锚点）
      let tStart = null, tPrev = null;
      let pinch = null;        // 双指状态：{ startDist, startZoom }
      let multiTouch = false;  // 本次手势含双指 → 结束时不再触发滑动翻图
      overlay.addEventListener('touchstart', (e) => {
        if (!overlay.classList.contains('open')) return;
        const ts = e.touches;
        if (ts.length >= 2) {
          multiTouch = true;
          const dx = ts[0].clientX - ts[1].clientX, dy = ts[0].clientY - ts[1].clientY;
          pinch = { startDist: Math.max(Math.sqrt(dx * dx + dy * dy), 1), startZoom: cgZoom };
          tStart = null; tPrev = null;
          return;
        }
        const t = ts[0]; if (!t) return;
        tStart = { x: t.clientX, y: t.clientY };
        tPrev = { x: t.clientX, y: t.clientY };
      }, { passive: true });
      overlay.addEventListener('touchmove', (e) => {
        if (!overlay.classList.contains('open')) return;
        const ts = e.touches;
        if (ts.length >= 2 && pinch) {
          e.preventDefault();
          const dx = ts[0].clientX - ts[1].clientX, dy = ts[0].clientY - ts[1].clientY;
          const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
          const midX = (ts[0].clientX + ts[1].clientX) / 2;
          const midY = (ts[0].clientY + ts[1].clientY) / 2;
          cgViewerZoomAt(pinch.startZoom * (dist / pinch.startDist), midX, midY);
          return;
        }
        const t = ts[0]; if (!t || !tStart) return;
        if (cgZoom > 1) {
          e.preventDefault();
          cgViewerPan(t.clientX - tPrev.x, t.clientY - tPrev.y);
        }
        tPrev = { x: t.clientX, y: t.clientY };
      }, { passive: false });
      overlay.addEventListener('touchend', (e) => {
        if (!overlay.classList.contains('open')) return;
        const ts = e.touches;
        if (multiTouch) {
          // 双指手势结束：剩一指则转成单指平移起点；不触发滑动翻图
          if (ts.length === 1) {
            const t = ts[0];
            tStart = { x: t.clientX, y: t.clientY };
            tPrev = { x: t.clientX, y: t.clientY };
          } else {
            tStart = null; tPrev = null;
          }
          pinch = null;
          if (ts.length === 0) multiTouch = false; // 【修复】手指全部抬起才复位，否则单指滑动翻图会永久失效
          return;
        }
        const t = e.changedTouches[0];
        if (t && cgZoom <= 1 && tStart) {
          const dx = t.clientX - tStart.x, dy = t.clientY - tStart.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) cgViewerStep(dx < 0 ? 1 : -1);
        }
        tStart = null; tPrev = null;
      }, { passive: true });
      // 鼠标：放大后按住拖拽平移；双击缩放
      let mDrag = null;
      img.addEventListener('mousedown', (e) => {
        if (!overlay.classList.contains('open') || cgZoom <= 1) return;
        e.preventDefault();
        mDrag = { x: e.clientX, y: e.clientY };
        img.style.cursor = 'grabbing';
      });
      doc.addEventListener('mousemove', (e) => {
        if (!mDrag) return;
        cgViewerPan(e.clientX - mDrag.x, e.clientY - mDrag.y);
        mDrag.x = e.clientX; mDrag.y = e.clientY;
      });
      doc.addEventListener('mouseup', () => {
        if (!mDrag) return;
        mDrag = null;
        const im2 = doc.getElementById('cg-viewer-img');
        if (im2) im2.style.cursor = cgZoom > 1 ? 'grab' : 'zoom-in';
      });
      img.addEventListener('dblclick', (e) => {
        if (!overlay.classList.contains('open')) return;
        e.preventDefault();
        cgViewerSetZoom(cgZoom > 1 ? 1 : 2.5);
      });
      // 键盘：←/→ 翻图，Esc 关闭
      doc.addEventListener('keydown', (e) => {
        if (!overlay.classList.contains('open')) return;
        // 输入框/文本域/可编辑元素内按键不拦截
        const tg = e.target && (e.target.tagName || '');
        if (tg === 'INPUT' || tg === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
        if (e.key === 'ArrowLeft') { e.preventDefault(); cgViewerStep(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); cgViewerStep(1); }
        else if (e.key === 'Escape') { overlay.classList.remove('open'); cgViewerResetZoom(); overlay._cgSeq = (overlay._cgSeq || 0) + 1; if (viewerAbort) { try { viewerAbort.abort(); } catch (e) {} viewerAbort = null; } if (cgViewerBlobUrl) { try { URL.revokeObjectURL(cgViewerBlobUrl); } catch (e) {} cgViewerBlobUrl = null; } }
      });
    }
    const info = parseSrc(src);
    if (!info) return;
    // 每次打开都强制同步作弊状态：内存变量可能与持久化 cg_cheat_unlock 脱节（实例重载/旧缓存），按最新状态重建列表
    try { cheatUnlock = readCheatUnlock(); } catch (e) {}
    cgViewerList = cgViewerBuildList(info);
    if (!cgViewerList.length) {
      try { toastr?.info?.('当前角色没有已解锁的场景', 'CG 图鉴'); } catch (e) {}
      return;
    }
    overlay.dataset.info = JSON.stringify(info); // 先写入基础信息，cgViewerShowPos 内定位
    // 从当前图定位序列位置
    let pos = cgViewerList.findIndex((x) => x.场景 === info.场景 && x.编号 === info.编号);
    cgViewerPos = pos < 0 ? 0 : pos;
    cgViewerResetZoom();
    cgViewerShowPos();
    overlay.classList.add('open');
  }

