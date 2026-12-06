/**
 * @file worldbook-sync.js
 * @description 世界书内嵌版本号比对、更新公告弹窗、防切卡双锁与 `createOrReplaceWorldbook` 整本替换器
 */

import { ASSET_TIMEOUT_MS, DEFAULT_WORLDBOOK_NAME, STORAGE_KEYS } from '../data/constants.js';
import { buildWorldbookSyncPopupContent } from '../ui/popup-html.js';
import {
  decodeAndVerifyWorldbookPayload,
  extractLocalWorldbookBuild,
  fetchTextWithTimeout,
  resolveRemoteUrl,
} from './codec-verify.js';
import {
  dispatchWorldbookStatusEvent,
  dispatchWorldbookSyncedEvent,
  getAllWorldbookNamesStrict,
  getBoundWorldbooksStrict,
  getCurrentCharIdentity,
  getSharedSyncLock,
  isSameCharIdentity,
  readSyncStorage,
  readWorldbookEntries,
  rebindPrimaryWorldbook,
  replaceFullWorldbook,
  showSyncConfirmPopup,
  toast,
  writeSyncStorage,
} from './host-bridge.js';

function abortCharSwitch({ lock, targetBook, popupShown, cloudBuild, message }) {
  if (lock) {
    lock.worldbookStatus = 'idle';
    dispatchWorldbookStatusEvent({ state: 'idle', bookName: targetBook });
  }
  toast('warning', message);
  return { status: 'aborted-char-switch', popupShown, localBuild: 0, cloudBuild };
}

async function downloadAndApplyWorldbook({
  wbMeta,
  targetBook,
  cloudBuild,
  cloudVerLabel,
  lock,
  isAutoInstall,
  expectedChar,
}) {
  lock.worldbookUpdating = true;
  lock.worldbookUpdatingAt = Date.now();
  lock.worldbookStatus = 'downloading';
  dispatchWorldbookStatusEvent({ state: 'downloading', bookName: targetBook, isAutoInstall });
  try {
    const baselineChar = expectedChar || getCurrentCharIdentity();
    toast('info', isAutoInstall ? '正在自动导入世界书…' : `正在下载世界书（${cloudVerLabel}）…`);

    const payloadUrl = resolveRemoteUrl(wbMeta.url, false);
    const rawPayload = await fetchTextWithTimeout(payloadUrl, ASSET_TIMEOUT_MS, { noStore: false });
    const cloudEntries = await decodeAndVerifyWorldbookPayload(rawPayload, {
      encoding: wbMeta.encoding,
      sha256: wbMeta.sha256,
      entryCount: wbMeta.entryCount,
    });

    if (!isSameCharIdentity(baselineChar, getCurrentCharIdentity())) {
      return abortCharSwitch({
        lock,
        targetBook,
        popupShown: !isAutoInstall,
        cloudBuild,
        message: '检测到下载期间切换了角色卡，已中止世界书写入',
      });
    }

    await replaceFullWorldbook(targetBook, cloudEntries);

    const latestBound = getBoundWorldbooksStrict();
    if (latestBound.ok && latestBound.primary !== targetBook) {
      if (!isSameCharIdentity(baselineChar, getCurrentCharIdentity())) {
        return abortCharSwitch({
          lock,
          targetBook,
          popupShown: !isAutoInstall,
          cloudBuild,
          message: '检测到写入后切换了角色卡，已中止世界书绑定',
        });
      }
      await rebindPrimaryWorldbook(targetBook, latestBound.additional);
    }

    writeSyncStorage(STORAGE_KEYS.DECLINED_WB_BUILD, '');
    lock.worldbookStatus = 'ready';
    dispatchWorldbookStatusEvent({ state: 'ready', bookName: targetBook });
    dispatchWorldbookSyncedEvent({
      bookName: targetBook,
      build: cloudBuild,
      versionLabel: cloudVerLabel,
      entryCount: cloudEntries.length,
    });

    toast(
      'success',
      isAutoInstall
        ? `世界书已自动导入并绑定（共 ${cloudEntries.length} 条）`
        : `主世界书《${targetBook}》已更新至 ${cloudVerLabel}（共 ${cloudEntries.length} 条）`
    );
    return {
      status: isAutoInstall ? 'auto-installed' : 'updated',
      popupShown: !isAutoInstall,
      localBuild: cloudBuild,
      cloudBuild,
      versionLabel: cloudVerLabel,
    };
  } catch (err) {
    lock.worldbookStatus = 'error';
    dispatchWorldbookStatusEvent({
      state: 'error',
      bookName: targetBook,
      message: err?.message || String(err),
    });
    if (isAutoInstall) {
      console.warn('[WuWa SyncHub] 世界书自动导入失败:', err);
      toast('error', '世界书自动导入失败，请点击底部「🔄 检查云端更新」重试');
      return { status: 'auto-install-failed', popupShown: false, localBuild: 0, cloudBuild };
    }
    throw err;
  } finally {
    lock.worldbookUpdating = false;
    lock.worldbookUpdatingAt = 0;
  }
}

/**
 * 检查、首次自动导入或按玩家意愿整本替换主世界书
 * @param {{
 *   bookName?: string,
 *   versionLabel?: string,
 *   build?: number,
 *   entryCount?: number,
 *   sha256?: string,
 *   encoding?: string,
 *   url?: string,
 *   changelog?: string
 * } | null | undefined} wbMeta
 * @param {{ manual?: boolean, updatedItems?: string[], changelog?: string }} [options]
 * @returns {Promise<{ status: string, popupShown?: boolean, localBuild?: number, cloudBuild?: number, versionLabel?: string }>}
 */
export async function checkAndSyncWorldbook(wbMeta, options = {}) {
  if (!wbMeta || !wbMeta.url || !Number.isFinite(Number(wbMeta.build))) {
    return { status: 'no-meta' };
  }

  const manual = Boolean(options.manual);
  const lock = getSharedSyncLock();
  if (lock.worldbookUpdating) {
    if (manual) toast('info', '世界书正在更新中，请稍候…');
    return { status: 'busy', popupShown: true };
  }
  if (lock.popupOpen) {
    if (manual) toast('info', '已有更新窗口处于打开状态，请先处理当前窗口');
    return { status: 'popup-busy', popupShown: true };
  }

  const updatedItems = Array.isArray(options.updatedItems) ? options.updatedItems : [];
  const fullChangelog = String(options.changelog || wbMeta.changelog || '').trim();
  const cloudBuild = Number(wbMeta.build);
  const cloudVerLabel = String(wbMeta.versionLabel || `build-${cloudBuild}`);

  const beforeChar = getCurrentCharIdentity();
  const boundRes = getBoundWorldbooksStrict();
  if (!boundRes.ok) {
    console.warn('[WuWa SyncHub] 读取当前角色卡绑定世界书异常，已中止自动操作:', boundRes.error);
    return { status: 'read-error', popupShown: false };
  }

  const namesRes = getAllWorldbookNamesStrict();
  if (!namesRes.ok || !Array.isArray(namesRes.names)) {
    console.warn('[WuWa SyncHub] 读取世界书列表异常，已中止自动操作:', namesRes.error);
    return { status: 'read-error', popupShown: false };
  }

  const defaultBookName = wbMeta.bookName || DEFAULT_WORLDBOOK_NAME;
  const allNames = namesRes.names;
  const primaryBound = boundRes.primary;
  const primaryExists = Boolean(primaryBound && allNames.includes(primaryBound));
  const defaultExists = allNames.includes(defaultBookName);

  // 分支 1：列表读取确认成功且既无已绑定主世界书、也无默认世界书 → 首次进卡，直接自动下载导入并绑定
  if (!primaryExists && !defaultExists) {
    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      return abortCharSwitch({
        targetBook: primaryBound || defaultBookName,
        popupShown: false,
        cloudBuild,
        message: '未检测到有效角色卡上下文或已切卡，已中止世界书自动导入',
      });
    }
    const targetBook = primaryBound || defaultBookName;
    return await downloadAndApplyWorldbook({
      wbMeta,
      targetBook,
      cloudBuild,
      cloudVerLabel,
      lock,
      isAutoInstall: true,
      expectedChar: beforeChar,
    });
  }

  // 分支 2：未绑定主世界书（或绑定名已失效），但酒馆中已有同名世界书 → 先校验非空并自动绑定，再按版本决定是否提示更新
  const targetBook = primaryExists ? primaryBound : defaultBookName;
  let localEntries = null;
  try {
    localEntries = await readWorldbookEntries(targetBook);
  } catch (err) {
    console.warn(`[WuWa SyncHub] 读取世界书《${targetBook}》条目抛错，已中止自动操作:`, err);
    return { status: 'read-error', popupShown: false };
  }

  if (!Array.isArray(localEntries)) {
    console.warn(`[WuWa SyncHub] 读取世界书《${targetBook}》返回非数组结果，已中止自动操作`);
    return { status: 'read-error', popupShown: false };
  }

  // 仅在确认读取成功且条目确为 0 条空壳时，才直接自动导入并绑定
  if (localEntries.length === 0) {
    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      return abortCharSwitch({
        targetBook,
        popupShown: false,
        cloudBuild,
        message: '检测到已切换角色卡，已中止世界书自动导入',
      });
    }
    return await downloadAndApplyWorldbook({
      wbMeta,
      targetBook,
      cloudBuild,
      cloudVerLabel,
      lock,
      isAutoInstall: true,
      expectedChar: beforeChar,
    });
  }

  let autoRebound = false;
  if (!primaryExists) {
    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      return abortCharSwitch({
        targetBook,
        popupShown: false,
        cloudBuild,
        message: '检测到已切换角色卡，已中止世界书自动绑定',
      });
    }
    await rebindPrimaryWorldbook(targetBook, boundRes.additional);
    autoRebound = true;
    lock.worldbookStatus = 'ready';
    dispatchWorldbookStatusEvent({ state: 'ready', bookName: targetBook });
    dispatchWorldbookSyncedEvent({
      bookName: targetBook,
      entryCount: localEntries.length,
    });
  }

  // 分支 3：已有世界书，比对版本印章
  const { build: localBuild, versionLabel: localVerLabel } = extractLocalWorldbookBuild(localEntries);
  const hasHealthyEntries = localEntries.length >= 100;
  const isUpToDate = hasHealthyEntries && localBuild >= cloudBuild;

  if (isUpToDate) {
    if (autoRebound) {
      toast('success', `已自动绑定主世界书《${targetBook}》`);
    }
    return {
      status: autoRebound ? 'rebound-up-to-date' : 'up-to-date',
      popupShown: false,
      localBuild,
      cloudBuild,
      versionLabel: localVerLabel || cloudVerLabel,
    };
  }

  if (!manual) {
    const declinedBuild = readSyncStorage(STORAGE_KEYS.DECLINED_WB_BUILD);
    if (declinedBuild === String(cloudBuild)) {
      return { status: 'declined', popupShown: false, localBuild, cloudBuild, versionLabel: cloudVerLabel };
    }
  }

  const { html, plainText } = buildWorldbookSyncPopupContent({
    bookName: targetBook,
    localVersionLabel: localVerLabel || '旧版本',
    cloudVersionLabel: cloudVerLabel,
    entryCount: wbMeta.entryCount || 0,
    changelog: fullChangelog,
    updatedItems,
    isReinstall: false,
  });

  const confirmed = await showSyncConfirmPopup(html, plainText, {
    okText: '我已备份，立即整本替换',
    cancelText: '暂不更新（本版不再提示）',
  });

  if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
    return abortCharSwitch({
      targetBook,
      popupShown: true,
      cloudBuild,
      message: '检测到弹窗确认期间切换了角色卡，已中止世界书更新',
    });
  }

  if (!confirmed) {
    if (!manual) {
      writeSyncStorage(STORAGE_KEYS.DECLINED_WB_BUILD, String(cloudBuild));
      toast('info', `已暂缓 ${cloudVerLabel} 世界书更新，需要时可点击「🔄 检查云端更新」手动更新`);
    }
    return { status: 'cancelled', popupShown: true, localBuild, cloudBuild };
  }

  if (lock.worldbookUpdating) {
    toast('warning', '世界书正在更新中，已忽略重复操作');
    return { status: 'busy', popupShown: true, localBuild, cloudBuild };
  }

  return await downloadAndApplyWorldbook({
    wbMeta,
    targetBook,
    cloudBuild,
    cloudVerLabel,
    lock,
    isAutoInstall: false,
    expectedChar: beforeChar,
  });
}
