import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrefsHandoffManager } from '../packages/sync-hub/core/prefs-handoff.js';
import { getSharedSyncLock } from '../packages/sync-hub/core/host-env.js';
import { STORAGE_KEYS } from '../packages/sync-hub/data/constants.js';

test('自动更新已读静默、新日志提示、手动检查可重复查看，未显示不记已读', async () => {
  const saved = new Map(['localStorage', 'callGenericPopup', 'toastr'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const values = new Map();
  const popups = [];
  const toasts = [];
  try {
    globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
    globalThis.callGenericPopup = async html => { popups.push(html); return 1; };
    globalThis.toastr = Object.fromEntries(['info', 'success', 'warning', 'error'].map(level => [level, text => toasts.push({ level, text })]));
    const manager = createPrefsHandoffManager();
    const notify = (hash, manual = false) => manager.notifySyncOutcome({ manual, manifest: { changelogHash: hash, changelog: `## 更新\n- ${hash}` }, uniqueUpdated: ['角色脚本'], wbRes: { status: 'up-to-date' } });
    await notify('first');
    assert.equal(popups.length, 1);
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'first');
    await notify('first');
    assert.equal(popups.length, 1);
    assert.deepEqual(toasts, []);
    await notify('second');
    assert.equal(popups.length, 2);
    await notify('second', true);
    assert.equal(popups.length, 3);
    manager.setAutoChangelogEnabled(false);
    await notify('muted');
    assert.equal(popups.length, 3);
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'second');
    manager.setAutoChangelogEnabled(true);
    const lock = getSharedSyncLock();
    lock.popupOpen = true;
    lock.popupOpenAt = Date.now();
    await notify('busy');
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'second');
    lock.popupOpen = false;
    await notify('busy');
    assert.equal(popups.length, 4);
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'busy');
    assert.deepEqual(toasts, []);
  } finally {
    getSharedSyncLock().popupOpen = false;
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('旧日志回退不会把未下载的新日志标成已读，恢复网络后仍可展示', async () => {
  const saved = new Map(['localStorage', 'callGenericPopup', 'fetch', 'alert'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const values = new Map([[STORAGE_KEYS.CACHED_CHANGELOG, 'old release notes'], [STORAGE_KEYS.CACHED_CHANGELOG_HASH, 'old-hash']]);
  const popups = [];
  let offline = true;
  const manifest = { schema: 'wuwa-release-sync/v2', changelogHash: 'new-hash', changelogUrl: 'https://example.com/changelog.txt' };
  try {
    globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
    globalThis.callGenericPopup = async html => { popups.push(html); return 1; };
    globalThis.fetch = async url => {
      if (String(url).includes('release-manifest')) return new Response(JSON.stringify(manifest));
      if (offline) throw new Error('offline');
      return new Response('NEW release notes');
    };
    const manager = createPrefsHandoffManager();
    const notify = () => manager.notifySyncOutcome({ manual: false, manifest, uniqueUpdated: ['角色脚本'], wbRes: { status: 'up-to-date' } });
    await notify();
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'old-hash');
    assert.match(popups.at(-1), /old release notes/);
    await manager.openChangelogViewer(() => false);
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'old-hash');
    offline = false;
    await notify();
    assert.match(popups.at(-1), /NEW release notes/);
    assert.equal(values.get(STORAGE_KEYS.SEEN_CHANGELOG_SIG), 'new-hash');
    assert.equal(popups.length, 3);
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
