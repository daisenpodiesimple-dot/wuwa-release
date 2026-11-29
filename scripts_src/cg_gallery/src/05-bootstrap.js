
  // ===== 启动 =====
  exposeGlobal('openCGGallery', openCGGallery);
  exposeGlobal('recordCGUnlock', recordCGUnlock);
  exposeGlobal('cgSwitchImg', cgSwitchImg);
  exposeGlobal('openCGFull', openCGFull);
  exposeGlobal('cgImgOnLoad', cgImgOnLoad);
  exposeGlobal('matchCGCharacter', matchCGCharacter);
  exposeGlobal('__CG_CHARACTERS__', CG_CHARACTERS);

  // 注入 .cg-card 公共样式（消息内正则渲染的图卡用它，含黑夜适配）
  try {
    if (!doc.getElementById('cg-card-style')) {
      const st = doc.createElement('style');
      st.id = 'cg-card-style';
      st.textContent = CSS.slice(CSS.indexOf('.cg-card{margin:'));
      doc.head.appendChild(st);
    }
  } catch (e) {}

  initCacheObserver();
  initCardEvents();
  initPicObserver();
  injectFeixunEntry();
  try { if (typeof waitGlobalInitialized === 'function') await waitGlobalInitialized('Mvu'); } catch (e) {}
  await initConfig();
  await fetchCgMap();
  await syncCgToVariables();
  refreshAffections();
  await scanLatestForUnlocks();
  try {
    if (typeof eventOn === 'function' && typeof Mvu !== 'undefined' && Mvu.events) {
      eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => { fetchCgMap(); refreshAffections(); scanLatestForUnlocks(); });
    }
  } catch (e) {}
  try {
    if (typeof eventOn === 'function' && typeof iframe_events !== 'undefined' && iframe_events.GENERATION_ENDED) {
      eventOn(iframe_events.GENERATION_ENDED, () => { scanLatestForUnlocks(); });
    }
  } catch (e) {}
  console.log('[CG图鉴] v1.12.1 插图系统已加载，支持角色:', CG_CHARACTERS.join('、'));
