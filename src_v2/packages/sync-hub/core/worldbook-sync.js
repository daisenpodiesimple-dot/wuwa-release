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
  dispatchWorldbookSyncedEvent,
  getAllWorldbookNames,
  getBoundWorldbooks,
  getCurrentCharIdentity,
  readSyncStorage,
  readWorldbookEntries,
  rebindPrimaryWorldbook,
  replaceFullWorldbook,
  showSyncConfirmPopup,
  toast,
  writeSyncStorage,
} from './host-bridge.js';

/**
 * 检查并按玩家意愿整本替换主世界书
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
 * @param {{ manual?: boolean }} [options]
 * @returns {Promise<{ status: string, localBuild?: number, cloudBuild?: number }>}
 */
export async function checkAndSyncWorldbook(wbMeta, options = {}) {
  if (!wbMeta || !wbMeta.url || !Number.isFinite(Number(wbMeta.build))) {
    return { status: 'no-meta' };
  }

  const manual = Boolean(options.manual);
  const updatedItems = Array.isArray(options.updatedItems) ? options.updatedItems : [];
  const fullChangelog = String(options.changelog || wbMeta.changelog || '').trim();
  const cloudBuild = Number(wbMeta.build);
  const cloudVerLabel = String(wbMeta.versionLabel || `build-${cloudBuild}`);

  const bound = getBoundWorldbooks();
  const targetBook = bound.primary || wbMeta.bookName || DEFAULT_WORLDBOOK_NAME;
  const allNames = getAllWorldbookNames();
  const bookExists = allNames.includes(targetBook);

  let localEntries = null;
  if (bookExists) {
    try {
      localEntries = await readWorldbookEntries(targetBook);
    } catch {
      localEntries = null;
    }
  }

  const { build: localBuild, versionLabel: localVerLabel } = extractLocalWorldbookBuild(localEntries);
  const hasHealthyEntries = Array.isArray(localEntries) && localEntries.length >= 100;
  const isUpToDate = bookExists && hasHealthyEntries && localBuild >= cloudBuild;

  if (isUpToDate) {
    return {
      status: 'up-to-date',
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
    localVersionLabel: bookExists ? localVerLabel : '未导入/未绑定',
    cloudVersionLabel: cloudVerLabel,
    entryCount: wbMeta.entryCount || 0,
    changelog: fullChangelog,
    updatedItems,
    isReinstall: isUpToDate,
  });

  const confirmed = await showSyncConfirmPopup(html, plainText, {
    okText: isUpToDate ? '重新覆盖修复世界书' : '我已备份，立即整本替换',
    cancelText: isUpToDate ? '关闭' : '暂不更新（本版不再提示）',
  });

  if (!confirmed) {
    if (!manual && !isUpToDate) {
      writeSyncStorage(STORAGE_KEYS.DECLINED_WB_BUILD, String(cloudBuild));
      toast('info', `已暂缓 ${cloudVerLabel} 世界书更新，需要时可点击「🔄 检查云端更新」手动更新`);
    }
    return { status: 'cancelled', popupShown: true, localBuild, cloudBuild };
  }

  // 防切卡锁（前置记录）
  const beforeChar = getCurrentCharIdentity();
  toast('info', `正在下载世界书（${cloudVerLabel}）…`);

  const payloadUrl = resolveRemoteUrl(wbMeta.url, false);
  const rawPayload = await fetchTextWithTimeout(payloadUrl, ASSET_TIMEOUT_MS, { noStore: false });
  const cloudEntries = await decodeAndVerifyWorldbookPayload(rawPayload, {
    encoding: wbMeta.encoding,
    sha256: wbMeta.sha256,
    entryCount: wbMeta.entryCount,
  });

  // 防切卡锁（后置复核）
  const afterChar = getCurrentCharIdentity();
  if (beforeChar.charId && afterChar.charId && beforeChar.charId !== afterChar.charId) {
    toast('warning', '检测到下载期间切换了角色卡，已安全中止世界书写入');
    return { status: 'aborted-char-switch', popupShown: true, localBuild, cloudBuild };
  }

  await replaceFullWorldbook(targetBook, cloudEntries);

  // 若当前角色卡尚未绑定该主世界书，顺手自动绑定
  const latestBound = getBoundWorldbooks();
  if (latestBound.primary !== targetBook) {
    await rebindPrimaryWorldbook(targetBook, latestBound.additional);
  }

  writeSyncStorage(STORAGE_KEYS.DECLINED_WB_BUILD, '');
  dispatchWorldbookSyncedEvent({
    bookName: targetBook,
    build: cloudBuild,
    versionLabel: cloudVerLabel,
    entryCount: cloudEntries.length,
  });

  toast('success', `主世界书《${targetBook}》已更新至 ${cloudVerLabel}（共 ${cloudEntries.length} 条）！`);
  return { status: 'updated', popupShown: true, localBuild, cloudBuild };
}
