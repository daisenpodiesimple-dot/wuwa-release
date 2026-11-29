  // 同时开关遮罩与面板（平级结构，JS 直接控制，不依赖 CSS 兄弟选择器）
  function setCgOpen(on) {
    const ov = doc.getElementById('cg-phone');
    const sh = doc.querySelector('.cg-shell');
    if (on) {
      // 先提交初始隐藏帧，再加 .open，确保 opacity 过渡生效（淡入）
      try { if (ov) void ov.offsetWidth; } catch (e) {}
      try { if (sh) void sh.offsetWidth; } catch (e) {}
      if (ov) ov.classList.add('open');
      if (sh) sh.classList.add('open');
    } else {
      if (ov) ov.classList.remove('open');
      if (sh) sh.classList.remove('open');
    }
  }

  // ===== 图鉴手机页 UI =====
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function ensureOverlay() {
    // 跨聊天残留清理：旧聊天实例创建的图鉴 DOM 带着旧闭包事件，复用会导致点击后数据回退成旧聊天
    try {
      const stale = doc.getElementById('cg-phone'); if (stale) stale.remove();
      const staleShell = doc.querySelector('.cg-shell'); if (staleShell) staleShell.remove();
      const staleViewer = doc.getElementById('cg-viewer'); if (staleViewer) staleViewer.remove();
    } catch (e) {}
    let overlay = doc.getElementById('cg-phone');
    if (!overlay) {
      overlay = doc.createElement('div');
      overlay.id = 'cg-phone';
      overlay.className = 'cg-phone';
      overlay.setAttribute('data-theme', theme);
      overlay.innerHTML = `
        <style>${CSS}</style>`;
      const cgShell = doc.createElement('div');
      cgShell.className = 'cg-shell';
      cgShell.setAttribute('data-theme', theme);
      cgShell.innerHTML = `
        <div class="cg-head">
          <span class="cg-title"><i class="fa-solid fa-images"></i> CG 图鉴</span>
          <div class="cg-head-actions">
            <div class="cg-control-group" id="cg-theme-group" title="白天/黑夜">
              <i class="fa-solid ${theme === 'dark' ? 'fa-moon' : 'fa-sun'}" id="cg-theme-icon"></i>
              <label class="cg-toggle"><input type="checkbox" id="cg-theme-switch" ${theme === 'dark' ? 'checked' : ''}><span class="cg-slider"></span></label>
            </div>
            <button class="cg-btn" id="cg-check-update" title="检查更新"><i class="fa-solid fa-arrows-rotate"></i></button>
            <button class="cg-btn" id="cg-clear-cache" title="清除图片缓存"><i class="fa-solid fa-broom"></i></button>
            <button class="cg-btn cg-close" id="cg-close-btn" title="关闭"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>
        <div class="cg-body">
          <div class="cg-search"><div class="cg-search-box"><i class="fa-solid fa-magnifying-glass"></i><input id="cg-search-input" type="text" placeholder="搜索角色..." value=""><span id="cg-search-clear" class="cg-search-clear" style="display:none">✕</span></div></div>
          <div id="cg-cheat-row" style="display:none;align-items:center;gap:8px;margin:8px 16px 0;padding:6px 12px;border-radius:10px;background:rgba(236,201,75,0.12);border:1px solid rgba(236,201,75,0.35);">
            <span style="font-size:12px;font-weight:700;color:var(--cg-text);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">作弊模式：全部解锁</span>
            <label class="cg-toggle" title="作弊模式开关"><input type="checkbox" id="cg-cheat-switch"><span class="cg-slider"></span></label>
          </div>
          <div class="cg-mode-seg" id="cg-mode-seg">
            <button data-mode="progress" class="active">收藏进度</button>
            <button data-mode="unlock">一键解锁</button>
          </div>
          <div class="cg-mode-panel" id="cg-mode-panel"></div>
          <div class="cg-char-tabs" id="cg-char-tabs"></div>
          <div class="cg-contrib" id="cg-contrib" style="display:none"></div>
          <div class="cg-form-tabs" id="cg-form-tabs" style="display:none"></div>
          <div class="cg-grid" id="cg-grid"></div>
        </div>
      `;
      doc.body.appendChild(overlay);
      doc.body.appendChild(cgShell);
      p$(doc.getElementById('cg-close-btn')).on('click', () => setCgOpen(false));
      p$(doc.getElementById('cg-check-update')).on('click', () => { checkForUpdates(); });
      p$(doc.getElementById('cg-clear-cache')).on('click', () => { clearImgCache(); });
      p$(doc.getElementById('cg-theme-switch')).on('change', function () {
        const next = this.checked ? 'dark' : 'light';
        theme = next;
        overlay.setAttribute('data-theme', next);
        const shellEl = doc.querySelector('.cg-shell'); if (shellEl) shellEl.setAttribute('data-theme', next);
        const ic = doc.getElementById('cg-theme-icon');
        if (ic) ic.className = 'fa-solid ' + (next === 'dark' ? 'fa-moon' : 'fa-sun');
        try { safeLS().setItem(LS_THEME, next); } catch (e) {}
        writeGlobalConfig(cgMap, theme); // 白天黑夜入全局变量，随配置一起 fallback
      });
      let cgBgDown = false;
      p$(overlay).on('mousedown', (e) => { cgBgDown = (e.target === overlay); });
      p$(overlay).on('mouseup', (e) => { if (cgBgDown && e.target === overlay) setCgOpen(false); });
      p$(doc.getElementById('cg-mode-seg')).on('click', 'button', function () {
        curMode = this.dataset.mode;
        render();
      });
      p$(doc.getElementById('cg-search-input')).on('input', function () {
        const raw = this.value;
        const v = raw.replace(/\s+/g, '').toLowerCase();
        if (v === '上上下下左右左右ba' || v === '↑↑↓↓←→←→ba' || v === 'ssxxzyzyba' || v === 'uuddlrlrba') {
          // 作弊码触发：清空搜索词、显示作弊开关（不进入搜索）
          this.value = '';
          searchQuery = '';
          render();
          toggleCgSearchClear();
          const row = doc.getElementById('cg-cheat-row');
          const sw = doc.getElementById('cg-cheat-switch');
          if (row) row.style.display = 'flex';
          if (sw) sw.checked = cheatUnlock;
          try { toastr?.info?.('作弊码生效！', 'CG 图鉴'); } catch (e) {}
          return;
        }
        searchQuery = raw.trim();
        render();
        toggleCgSearchClear();
      });
      p$(doc.getElementById('cg-cheat-switch')).on('change', async function () {
        cheatUnlock = this.checked;
        await writeCheatUnlock(cheatUnlock);
        try { toastr?.info?.(cheatUnlock ? '作弊模式开启：全部 CG 已解锁' : '作弊模式关闭', 'CG 图鉴'); } catch (e) {}
        render();
        // 关闭后开关行消失（下次需重新输入作弊码）
        if (!cheatUnlock) {
          const row = doc.getElementById('cg-cheat-row');
          if (row) row.style.display = 'none';
        }
      });
      // 初始化：聊天变量中作弊开关为开时，直接显示开关行并保持开启
      cheatUnlock = readCheatUnlock();
      if (cheatUnlock) {
        const row = doc.getElementById('cg-cheat-row');
        const sw = doc.getElementById('cg-cheat-switch');
        if (row) row.style.display = 'flex';
        if (sw) sw.checked = true;
      }
      p$(doc.getElementById('cg-search-clear')).on('click', function () {
        const inp = doc.getElementById('cg-search-input');
        if (!inp) return;
        inp.value = '';
        searchQuery = '';
        render();
        toggleCgSearchClear();
        try { inp.focus(); } catch (e) {}
      });
      function toggleCgSearchClear() {
        const inp = doc.getElementById('cg-search-input');
        const clr = doc.getElementById('cg-search-clear');
        if (inp && clr) clr.style.display = inp.value ? '' : 'none';
      }
      p$(doc.getElementById('cg-char-tabs')).on('click', '.cg-chip', function () { curChar = this.dataset.char; curForm = (cgMap.角色[curChar].形态 || ['默认'])[0]; render(); });
      p$(doc.getElementById('cg-form-tabs')).on('click', '.cg-chip', function () { curForm = this.dataset.form; render(); });
      p$(doc.getElementById('cg-mode-panel')).on('change', '.cg-toggle input', function () {
        const c = this.dataset.char;
        if (this.checked) {
          if (getAffection(c) < AFF_THRESHOLD) { this.checked = false; try { toastr?.warning?.(`${c} 的好感度不足 ${AFF_THRESHOLD}，无法开启`); } catch (e) {} return; }
          unlockAllForCharacter(c, true);
          try { toastr?.success?.(`已开启 ${c} 的满好感解锁`, 'CG 图鉴'); } catch (e) {}
        } else {
          closePreviewForCharacter(c);
          try { toastr?.info?.(`已关闭 ${c} 的满好感解锁`); } catch (e) {}
        }
        render();
      });
      p$(doc.getElementById('cg-grid')).on('click', '.cg-item.unlocked', function (e) {
        if (e.target.closest('.cg-switch')) return;
        const 角色 = this.dataset.char, 形态 = this.dataset.form, 分类 = this.dataset.cat, 场景 = this.dataset.scene;
        showViewer(imgUrl(角色, 形态, 分类, 场景, 1));
      });
      p$(doc.getElementById('cg-grid')).on('click', '.cg-switch', function (e) {
        e.stopPropagation();
        const item = this.closest('.cg-item');
        const 角色 = item.dataset.char, 形态 = item.dataset.form, 分类 = item.dataset.cat, 场景 = item.dataset.scene;
        const max = cgMap.编号上限 || 2;
        const cur = parseInt(item.dataset.n || '1', 10);
        const n = cur >= max ? 1 : cur + 1;
        item.dataset.n = String(n);
        const img = item.querySelector('img');
        const url = imgUrl(角色, 形态, 分类, 场景, n);
        getCached(url).then((c) => { img.src = c || url; });
        this.textContent = `${n}/${max}`;
      });
    }
    return overlay;
  }

  function render() {
    const overlay = doc.getElementById('cg-phone');
    if (!overlay) return;
    try { cheatUnlock = readCheatUnlock(); } catch (e) {} // 每次渲染同步作弊状态，网格/列表按最新解锁显示
    if (!curChar) { curChar = CG_CHARACTERS[0] || null; }
    if (!curChar) return;

    // ---- 模式 seg 高亮（切换反馈）----
    doc.querySelectorAll('#cg-mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === curMode));

    // ---- 搜索过滤（会切换 curChar，info 必须在过滤之后再取）----
    const allChars = CG_CHARACTERS;
    const chars = searchQuery
      ? allChars.filter((c) => {
          const ci = cgMap.角色[c];
          const trigs = (ci.触发词 || [c]).join('');
          return c.includes(searchQuery) || trigs.includes(searchQuery);
        })
      : allChars;
    // 角色名按好感度由高到低排序（收藏进度 & 一键解锁共用）
    chars.sort((a, b) => getAffection(b) - getAffection(a));
    if (!chars.includes(curChar)) { curChar = chars.length ? chars[0] : null; }

    // ---- 无匹配角色时 ----
    if (!curChar) {
      doc.getElementById('cg-char-tabs').innerHTML = '';
      const ce = doc.getElementById('cg-contrib'); if (ce) { ce.style.display = 'none'; ce.innerHTML = ''; }
      doc.getElementById('cg-form-tabs').innerHTML = ''; doc.getElementById('cg-form-tabs').style.display = 'none';
      doc.getElementById('cg-mode-panel').innerHTML = '<div class="cg-empty">没有匹配的角色</div>';
      doc.getElementById('cg-grid').innerHTML = '<div class="cg-empty">没有匹配的角色</div>';
      return;
    }

    // ---- 当前角色信息（搜索/切换后重取）----
    const info = cgMap.角色[curChar];
    if (!curForm || !info.形态.includes(curForm)) curForm = (info.形态 || ['默认'])[0];

    // ---- 模式面板（紧凑条 + 点击展开列表，默认收起给图片让空间）----
    const panel = doc.getElementById('cg-mode-panel');
    // 点击名字重绘时保持展开列表的滚动位置（不重置到顶部）
    const listScroll = (panel.querySelector('.cg-char-list') || { scrollTop: 0 }).scrollTop;
    let ph = '';
    if (curMode === 'progress') {
      let tu = 0, tt = 0;
      for (const c of allChars) { const s = getCharStats(c); tu += s.已解锁; tt += s.总数; }
      const pct = tt > 0 ? Math.round((tu / tt) * 100) : 0;
      ph = `<div class="cg-panel-bar" id="cg-panel-bar">
        <span class="cg-panel-title"><i class="fa-solid fa-chart-simple"></i> 原解锁进度</span>
        <span class="cg-panel-pct">${pct}%</span>
        <span class="cg-panel-sub">${tu}/${tt} 场景</span>
        <span class="cg-panel-arrow">${panelExpanded ? '▾' : '▸'}</span>
      </div>`;
      if (panelExpanded) {
        ph += `<div class="cg-char-list">` + (chars.length ? chars.map((c) => {
          const s = getCharStats(c);
          const cp = s.总数 > 0 ? Math.round((s.已解锁 / s.总数) * 100) : 0;
          const aff = getAffection(c);
          return `<div class="cg-char-row" data-char="${esc(c)}">
            <span class="cg-char-name">${esc(c)}</span>
            <span class="cg-aff"><i class="fa-solid fa-heart"></i> ${aff}</span>
            <span class="cg-char-bar"><i style="width:${cp}%"></i></span>
            <span class="cg-char-num">${s.已解锁}/${s.总数}</span>
          </div>`;
        }).join('') : '<div class="cg-empty">无匹配角色</div>') + (chars.length ? `<div style="text-align:center;color:var(--cg-sub2);font-size:11px;padding:10px 0 4px;opacity:.8">更多角色持续更新中……</div>` : '') + `</div>`;
      }
    } else {
      let openedCount = 0;
      for (const c of allChars) if (isPreviewOpen(c)) openedCount++;
      ph = `<div class="cg-panel-bar" id="cg-panel-bar">
        <span class="cg-panel-title"><i class="fa-solid fa-key"></i> 满好感解锁</span>
        <span class="cg-panel-sub">已开 ${openedCount} 人 · 好感≥${AFF_THRESHOLD}</span>
        <span class="cg-panel-arrow">${panelExpanded ? '▾' : '▸'}</span>
      </div>`;
      if (panelExpanded) {
        ph += `<div class="cg-char-list">` + (chars.length ? chars.map((c) => {
          const s = getCharStats(c);
          const aff = getAffection(c);
          const canUnlock = aff >= AFF_THRESHOLD;
          const open = isPreviewOpen(c);
          return `<div class="cg-char-row" data-char="${esc(c)}">
            <span class="cg-char-name">${esc(c)}</span>
            <span class="cg-char-num">原解锁 ${s.已解锁}/${s.总数}</span>
            <span class="cg-aff-badge${aff >= AFF_THRESHOLD ? ' hi' : ' lo'}"><i class="fa-solid fa-heart"></i> ${aff}</span>
            <i class="cg-prev-ic fa-solid ${canUnlock ? 'fa-lock-open' : 'fa-lock'}" title="${canUnlock ? '满好感解锁' : '好感度不足，无法开启'}"></i>
            <label class="cg-toggle" title="${open ? '关闭满好感解锁' : canUnlock ? '开启满好感解锁' : '好感度不足，无法开启'}"><input type="checkbox" data-char="${esc(c)}" ${open ? 'checked' : ''} ${(canUnlock || open) ? '' : 'disabled'}><span class="cg-slider"></span></label>
          </div>`;
        }).join('') : '<div class="cg-empty">无匹配角色</div>') + (chars.length ? `<div style="text-align:center;color:var(--cg-sub2);font-size:11px;padding:10px 0 4px;opacity:.8">更多角色持续更新中……</div>` : '') + `</div>`;
      }
    }
    panel.innerHTML = ph;
    // 恢复展开列表的滚动位置（列表 DOM 已重建）
    const listAfter = panel.querySelector('.cg-char-list');
    if (listAfter && listScroll) listAfter.scrollTop = listScroll;
    const bar = doc.getElementById('cg-panel-bar');
    if (bar) p$(bar).on('click', () => { panelExpanded = !panelExpanded; render(); });
    panel.querySelectorAll('.cg-char-row').forEach((row) => {
      p$(row).on('click', (e) => { if (e.target.closest('.cg-toggle')) return; curChar = row.dataset.char; curForm = (cgMap.角色[curChar].形态 || ['默认'])[0]; render(); });
    });

    // ---- 角色 tabs（搜索过滤后）----
    const tabsEl = doc.getElementById('cg-char-tabs');
    tabsEl.innerHTML = chars.map((c) => `<button class="cg-chip${c === curChar ? ' active' : ''}" data-char="${esc(c)}">${esc(c)}</button>`).join('');
    // 当前角色不在可视区时，自动把名字横排滚动到对应位置（搜索/列表跳转后不丢焦点）
    let activeChip = null;
    tabsEl.querySelectorAll('.cg-chip').forEach((el) => { if (el.dataset.char === curChar) activeChip = el; });
    if (activeChip) {
      const tr = activeChip.getBoundingClientRect(), vr = tabsEl.getBoundingClientRect();
      if (tr.left < vr.left || tr.right > vr.right) {
        try { activeChip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) { activeChip.scrollIntoView(true); }
      }
    }

    // ---- 贡献者行（角色tabs下方、形态tabs上方；老版 cg_map 无此字段则隐藏）----
    const contribEl = doc.getElementById('cg-contrib');
    const contribs = (info.贡献人 || []).filter(Boolean);
    if (contribEl) {
      if (contribs.length) {
        contribEl.style.display = '';
        contribEl.innerHTML = `<span class="cg-contrib-label"><i class="fa-solid fa-palette"></i> 贡献者：</span>`
          + contribs.map((n) => `<span class="cg-contrib-name">${esc(n)}</span>`).join('<span class="cg-contrib-dot">·</span>');
      } else { contribEl.style.display = 'none'; contribEl.innerHTML = ''; }
    }

    // ---- 形态 tabs ----
    const ft = doc.getElementById('cg-form-tabs');
    const forms = info.形态 || ['默认'];
    ft.style.display = forms.length > 1 ? '' : 'none';
    ft.innerHTML = forms.map((f) => `<button class="cg-chip${f === curForm ? ' active' : ''}" data-form="${esc(f)}">${esc(f)}</button>`).join('');

    // ---- 场景网格：SFW 段在前、NSFW 段在后，段间用分栏标记隔开（不限制高度，shell 整体滚动）----
    const grid = doc.getElementById('cg-grid');
    const max = cgMap.编号上限 || 2;
    const sepHtml = (tag) => `<div class="cg-sep"><span class="cg-sep-line"></span><span class="cg-sep-tag">${tag}</span><span class="cg-sep-line"></span></div>`;
    const sectionHtml = (cat) => (cgMap.场景[cat] || []).map((s) => {
      const unlocked = isSceneUnlocked(curChar, curForm, cat, s);
      if (!unlocked) {
        return `<div class="cg-item locked"><i class="fa-solid fa-lock"></i><span>locked</span><div class="cg-item-label">${esc(s)}</div></div>`;
      }
      const url = imgUrl(curChar, curForm, cat, s, 1);
      return `<div class="cg-item unlocked" data-char="${esc(curChar)}" data-form="${esc(curForm)}" data-cat="${cat}" data-scene="${esc(s)}" data-n="1">
        <img data-cg-src="${esc(url)}" src="${esc(url)}" alt="${esc(s)}" loading="lazy" onerror="this.style.opacity=0.15">
        ${max > 1 ? `<div class="cg-switch">1/${max}</div>` : ''}
        <div class="cg-item-label">${esc(s)}</div>
      </div>`;
    }).join('');
    grid.innerHTML = sepHtml('SFW') + sectionHtml('SFW') + sepHtml('NSFW') + sectionHtml('NSFW') || '<div class="cg-empty">暂无场景</div>';
    scanCache();
  }

  function openCGGallery(角色) {
    const overlay = ensureOverlay();
    if (角色 && cgMap.角色[角色]) { curChar = 角色; curForm = (cgMap.角色[角色].形态 || ['默认'])[0]; }
    refreshAffections().then(() => render());
    // 首次打开时 overlay 刚创建：强制 reflow 让初始 opacity:0 先提交一帧，再加 .open，淡入过渡才生效
    try { void overlay.offsetWidth; } catch (e) {}
    setCgOpen(true);
  }

  // ===== 飞讯搜索栏入口注入（.fx-quick-btn 同款：蓝色图标+文字，不碰飞讯.js）=====
  function injectFeixunEntry() {
    // 注入 !important 样式：修复 .fx-search-input 的 flex min-width:auto 导致搜索栏溢出、按钮被顶出面板的问题
    try {
      if (!doc.getElementById('cg-fx-style')) {
        const st = doc.createElement('style');
        st.id = 'cg-fx-style';
        st.textContent = '.fx-search-bar .fx-search-input { min-width: 0 !important; }';
        (doc.head || doc.body).appendChild(st);
      }
    } catch (e) {}
    let tries = 0;
    const timer = setInterval(() => {
      try {
        const bar = p$('.fx-search-bar');
        if (bar.length && !bar.find('.cg-fx-entry').length) {
          const btn = p$('<div class="fx-quick-btn cg-fx-entry" title="CG 图鉴"><i class="fa-solid fa-images"></i><span>CG图鉴</span></div>');
          btn.on('click', () => {
            try {
              const closeBtn = p$('#fx-close-btn');
              if (closeBtn.length) closeBtn.trigger('click');
              else p$('#fx-main-panel').hide();
            } catch (e) {}
            openCGGallery();
          });
          bar.append(btn);
          clearInterval(timer);
          return;
        }
      } catch (e) {}
      if (++tries > 120) clearInterval(timer);
    }, 500);
  }

