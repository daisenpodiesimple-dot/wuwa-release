/**
 * @file idb-kit.js
 * @description 终端统一 IndexedDB 连接池与安全存储封装（支持优雅降级与 teardown 全量回收）
 */

import { getIndexedDB } from '../host-env.js';

/** 保持 100% 向后兼容的既有 IndexedDB 库名与 Store 映射 */
export const TERMINAL_IDB_STORES = Object.freeze({
  FEIXUN_IMAGES: Object.freeze({ dbName: 'feixunImgCacheDB', version: 1, storeName: 'images' }),
  CG_IMAGES: Object.freeze({ dbName: 'wuwa_cg_cache', version: 1, storeName: 'imgs' }),
  MOMENTS_MEDIA: Object.freeze({ dbName: 'feixunMomentsMediaDB', version: 1, storeName: 'media' }),
  RADIO_CATALOG: Object.freeze({ dbName: 'wuwa_radio_catalog_db', version: 1, storeName: 'catalog' }),
});

/** @type {Map<string, { idb: IDBFactory, db: IDBDatabase | null, promise: Promise<IDBDatabase | null> }>} */
const dbPool = new Map();

function listenOnce(target, event, handler) {
  if (!target) return;
  if (typeof target.addEventListener === 'function') {
    target.addEventListener(event, handler, { once: true });
    return;
  }
  target[`on${event}`] = handler;
}

function closeEntrySafely(poolKey, entry) {
  dbPool.delete(poolKey);
  try {
    if (entry?.db && typeof entry.db.close === 'function') {
      entry.db.close();
    }
  } catch {
    // ignore close error
  }
}

async function acquirePooledDb({ dbName, version = 1, storeName, onUpgrade }) {
  const idb = getIndexedDB();
  if (!idb || typeof idb.open !== 'function' || !dbName || !storeName) {
    return null;
  }
  const poolKey = `${dbName}::${version}`;
  const existing = dbPool.get(poolKey);
  if (existing) {
    if (existing.idb === idb) {
      return existing.promise;
    }
    closeEntrySafely(poolKey, existing);
  }

  /** @type {{ idb: IDBFactory, db: IDBDatabase | null, promise: Promise<IDBDatabase | null> }} */
  const entry = { idb, db: null, promise: null };
  entry.promise = new Promise((resolve) => {
    let settled = false;
    const finish = (db) => {
      if (settled) return;
      settled = true;
      if (!db) dbPool.delete(poolKey);
      resolve(db || null);
    };

    try {
      const req = idb.open(dbName, version);
      listenOnce(req, 'upgradeneeded', (ev) => {
        try {
          const db = /** @type {IDBOpenDBRequest} */ (ev?.target || req)?.result;
          if (!db) return;
          if (!db.objectStoreNames?.contains?.(storeName)) {
            db.createObjectStore(storeName);
          }
          if (typeof onUpgrade === 'function') {
            onUpgrade(db, ev);
          }
        } catch {
          // ignore upgrade hook failure
        }
      });
      listenOnce(req, 'success', (ev) => {
        const db = /** @type {IDBOpenDBRequest} */ (ev?.target || req)?.result || null;
        if (!db) {
          finish(null);
          return;
        }
        entry.db = db;
        listenOnce(db, 'close', () => {
          if (dbPool.get(poolKey) === entry) dbPool.delete(poolKey);
        });
        listenOnce(db, 'versionchange', () => {
          if (dbPool.get(poolKey) === entry) closeEntrySafely(poolKey, entry);
        });
        finish(db);
      });
      listenOnce(req, 'error', () => finish(null));
      listenOnce(req, 'blocked', () => finish(null));
    } catch {
      finish(null);
    }
  });

  dbPool.set(poolKey, entry);
  return entry.promise;
}

/**
 * 打开（并池化复用）指定的 IndexedDB ObjectStore
 * @param {{ dbName: string, version?: number, storeName: string, onUpgrade?: (db: IDBDatabase, event: Event) => void }} options
 * @returns {{
 *   open: () => Promise<IDBDatabase | null>,
 *   get: (key: IDBValidKey) => Promise<any>,
 *   put: (key: IDBValidKey, value: any) => Promise<boolean>,
 *   delete: (key: IDBValidKey) => Promise<boolean>,
 *   clear: () => Promise<boolean>,
 *   getAllKeys: () => Promise<IDBValidKey[]>,
 *   getAll: () => Promise<any[]>,
 *   getAllEntries: () => Promise<{ keys: IDBValidKey[], values: any[] }>,
 *   close: () => Promise<void>
 * }}
 */
export function openIdbStore({ dbName, version = 1, storeName, onUpgrade }) {
  const poolKey = `${dbName}::${version}`;
  const open = () => acquirePooledDb({ dbName, version, storeName, onUpgrade });

  async function runRead(executor, fallback) {
    const db = await open();
    if (!db) return fallback;
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        executor(store, tx, resolve, fallback);
        listenOnce(tx, 'error', () => resolve(fallback));
        listenOnce(tx, 'abort', () => resolve(fallback));
      } catch {
        resolve(fallback);
      }
    });
  }

  async function runWrite(executor) {
    const db = await open();
    if (!db) return false;
    return await new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        listenOnce(tx, 'complete', () => done(true));
        listenOnce(tx, 'error', () => done(false));
        listenOnce(tx, 'abort', () => done(false));
        const req = executor(store);
        if (req) listenOnce(req, 'error', () => done(false));
      } catch {
        done(false);
      }
    });
  }

  return {
    open,
    get(key) {
      if (key === undefined || key === null) return Promise.resolve(null);
      return runRead((store, _tx, resolve, fallback) => {
        const req = store.get(key);
        listenOnce(req, 'success', () => {
          resolve(req.result !== undefined ? req.result : fallback);
        });
        listenOnce(req, 'error', () => resolve(fallback));
      }, null);
    },
    put(key, value) {
      if (key === undefined || key === null) return Promise.resolve(false);
      return runWrite((store) => store.put(value, key));
    },
    delete(key) {
      if (key === undefined || key === null) return Promise.resolve(false);
      return runWrite((store) => store.delete(key));
    },
    clear() {
      return runWrite((store) => store.clear());
    },
    getAllKeys() {
      return runRead((store, _tx, resolve, fallback) => {
        const req = store.getAllKeys();
        listenOnce(req, 'success', () => resolve(Array.isArray(req.result) ? req.result : fallback));
        listenOnce(req, 'error', () => resolve(fallback));
      }, []);
    },
    getAll() {
      return runRead((store, _tx, resolve, fallback) => {
        const req = store.getAll();
        listenOnce(req, 'success', () => resolve(Array.isArray(req.result) ? req.result : fallback));
        listenOnce(req, 'error', () => resolve(fallback));
      }, []);
    },
    getAllEntries() {
      return runRead((store, tx, resolve, fallback) => {
        const vReq = store.getAll();
        const kReq = store.getAllKeys();
        listenOnce(tx, 'complete', () => {
          resolve({
            keys: Array.isArray(kReq.result) ? kReq.result : [],
            values: Array.isArray(vReq.result) ? vReq.result : [],
          });
        });
        listenOnce(vReq, 'error', () => resolve(fallback));
        listenOnce(kReq, 'error', () => resolve(fallback));
      }, { keys: [], values: [] });
    },
    async close() {
      const entry = dbPool.get(poolKey);
      if (entry) closeEntrySafely(poolKey, entry);
    },
  };
}

/**
 * 关闭并释放连接池中所有已打开的 IndexedDB 连接（用于脚本 teardown / 热重载清理）
 */
export function closeAllIdbStores() {
  for (const [poolKey, entry] of Array.from(dbPool.entries())) {
    closeEntrySafely(poolKey, entry);
  }
}
