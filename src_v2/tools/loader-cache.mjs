/**
 * 两个独立加载器共用的可选缓存。构建时内联，不依赖宿主脚本或模块作用域。
 * 超时、阻塞、无权限和事务异常一律按未命中处理，不阻断在线启动。
 */
export function accessLoaderCache(dbName, storeName, key, record) {
  return new Promise((resolve) => {
    let db, tx, finished = false;
    const close = (connection) => {
      try { connection?.close(); } catch { /* 已关闭 */ }
    };
    const finish = (value = null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      close(db);
      resolve(value);
    };
    const timer = setTimeout(() => {
      try { tx?.abort(); } catch { /* 事务可能已结束 */ }
      finish();
    }, 1500);
    try {
      const idb = window.indexedDB || window.parent?.indexedDB;
      if (!idb) return finish();
      const req = idb.open(dbName, 1);
      req.onblocked = req.onerror = () => finish();
      req.onupgradeneeded = () => {
        const conn = req.result;
        if (!conn.objectStoreNames.contains(storeName)) conn.createObjectStore(storeName);
      };
      req.onsuccess = () => {
        db = req.result;
        if (finished) return close(db);
        db.onversionchange = () => close(db);
        try {
          const write = record !== undefined;
          tx = db.transaction(storeName, write ? 'readwrite' : 'readonly');
          const store = tx.objectStore(storeName);
          const request = write ? store.put(record, key) : store.get(key);
          tx.oncomplete = () => finish(write ? true : request.result ?? null);
          tx.onerror = tx.onabort = () => finish();
        } catch { finish(); }
      };
    } catch { finish(); }
  });
}

export function inlineLoaderCache(template) {
  const marker = '/* __WUWA_LOADER_CACHE__ */';
  if (!template.includes(marker)) throw new Error('加载器模板缺少缓存入口');
  return template.replace(marker, () => accessLoaderCache.toString());
}
