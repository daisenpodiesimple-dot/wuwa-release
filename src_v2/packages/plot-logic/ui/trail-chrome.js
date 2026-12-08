/**
 * @file trail-chrome.js
 * @description 漂泊行迹样式聚合、快照派生、顶底栏与不遮挡通知条渲染
 */

import { getCompanionStatusList, getCompanionsUnlockedAtVersion } from '../../../shared/contracts/companion.js';
import { computeNextStoryStep, getCompanionMap, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import { getCurrentDepth } from '../core/host-env.js';
import { getSkippedSummariesState } from '../core/jump-handoff.js';
import { computeStoryRevision, plotRuntimeState } from '../core/manual-actions.js';
import { getPendingAiAdvanceOffer } from '../core/runtime-flow.js';
import tokensThemeCss from './styles/00-tokens-theme.css';
import chromeLayersCss from './styles/00-chrome-layers.css';
import atlasRegionCss from './styles/01-atlas-region.css';
import regionMobileCss from './styles/01-region-mobile.css';
import folioDockCss from './styles/02-folio-dock.css';
import companionsCss from './styles/03-companions.css';
import dialogsMobileCss from './styles/04-dialogs-mobile.css';
import stackMinimalCss from './styles/05-stack-minimal.css';
import { buildMainlineRows } from './atlas-region-view.js';
import {
  applyReliableBgVar,
  btn,
  el,
  extractPresentCast,
  getRegionMeta,
  resolveRegionScenePath,
  resolveRegionSealPath,
  resolveRoverVariant,
} from './ui-helpers.js';

export const COMBINED_CSS = [
  tokensThemeCss,
  chromeLayersCss,
  atlasRegionCss,
  regionMobileCss,
  folioDockCss,
  companionsCss,
  dialogsMobileCss,
  stackMinimalCss,
].join('\n');

export function buildActiveInfo(statData, storyMap, companionMap, rows) {
  const st = statData?._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
  const majorVerIdx = Math.max(0, Math.min(Number(st.majorVerIdx) || 0, Math.max(0, storyMap.length - 1)));
  const verObj = storyMap[majorVerIdx];
  const partIdx = verObj ? Math.max(0, Math.min(Number(st.partIdx) || 0, Math.max(0, verObj.parts.length - 1))) : 0;
  const isPostScript = Boolean(st.isPostScript);
  const activeCompanion = st.activeCompanion || null;
  const activeMainRow = rows.find((r) => r.vi === majorVerIdx && r.pi === partIdx) || rows[0] || null;
  const nextStep = computeNextStoryStep(st, storyMap, companionMap, { skipPostScript: false });
  const nextTargetRow = nextStep && !nextStep.activeCompanion
    ? rows.find((r) => r.vi === nextStep.majorVerIdx && r.pi === nextStep.partIdx) || null
    : null;
  const nextDisplay = nextStep ? getStoryDisplayString(nextStep, storyMap, companionMap) : '';
  const hasNextVersion = majorVerIdx + 1 < storyMap.length;
  const nextVerFirstRow = hasNextVersion ? rows.find((r) => r.vi === majorVerIdx + 1 && r.pi === 0) || null : null;
  const pendingOffer = getPendingAiAdvanceOffer();
  const displayStr = getStoryDisplayString(st, storyMap, companionMap);
  return {
    st,
    majorVerIdx,
    partIdx,
    isPostScript,
    activeCompanion,
    activeMainRow,
    nextStep,
    nextTargetRow,
    nextDisplay,
    hasNextVersion,
    nextVerFirstRow,
    pendingOffer,
    displayStr,
  };
}

export function rebuildSnapshot(uiState, statInput) {
  const stat = statInput || uiState.statData || plotRuntimeState.lastUiData || {};
  uiState.statData = stat;
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();
  const roverVariant = resolveRoverVariant(stat);
  const rows = buildMainlineRows(storyMap, roverVariant);
  const activeInfo = buildActiveInfo(stat, storyMap, companionMap, rows);
  const curVer = activeInfo.activeMainRow?.version || '1.0';
  const completedMap = stat?.剧情?.已完成伴星 || {};
  const companionList = getCompanionStatusList(curVer, companionMap, completedMap);

  uiState.rows = rows;
  uiState.activeInfo = activeInfo;
  uiState.companionList = companionList;
  return { storyMap, roverVariant, rows, activeInfo, companionList };
}

export function shouldSyncFocusCommand(commandObj) {
  if (!commandObj || typeof commandObj !== 'object') return false;
  return Boolean(
    commandObj.推进剧情 || commandObj.开启伴星 || commandObj.退出伴星 ||
    commandObj.跳转版本_选项 || commandObj.跳转版本 || commandObj.重置状态
  );
}

export function applySceneRegionBg(root, regionId, isStale, onBgError, includeBase = false) {
  const scene = root?.querySelector('.scene');
  if (!scene) return;
  applyReliableBgVar(scene, '--land', resolveRegionScenePath(regionId), isStale, onBgError);
  applyReliableBgVar(scene, '--region-seal', resolveRegionSealPath(regionId), isStale);
  if (includeBase) applyReliableBgVar(scene, '--base-texture', 'JourneyArt/atlas/bottom_terrain.webp', isStale);
}

export function computeUiFingerprint(statData) {
  const stat = statData || {};
  const plot = stat.剧情 || {};
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();
  const offer = getPendingAiAdvanceOffer();
  const offerSig = offer
    ? `${offer.revision || ''}|${offer.stamp || ''}|${offer.termCond || ''}|${offer.nextLabel || ''}`
    : '';
  const wbState = getSkippedSummariesState();
  const tempWbSig = wbState?.active
    ? `1:${(wbState.versions || []).join(',')}:${wbState.uids?.length || 0}`
    : '0';
  return JSON.stringify([
    computeStoryRevision(stat),
    getCurrentDepth(),
    offerSig,
    tempWbSig,
    storyMap.length,
    companionMap.length,
    Boolean(stat._backupContext),
    stat.世界?.当前时间 ?? '',
    plot.战斗状态 ?? '',
    resolveRoverVariant(stat),
    extractPresentCast(stat),
    plot.分歧 || null,
    plot.约定 || null,
    plot.事件 || null,
    plot.伏笔 || null,
    plot.剧情触发器 || null,
  ]);
}

function formatWbVersionRange(versions) {
  const list = Array.isArray(versions) ? versions.filter(Boolean) : [];
  if (list.length === 0) return '过往版本';
  if (list.length === 1) return `v${list[0]}`;
  return `v${list[0]}~v${list[list.length - 1]}`;
}

export function renderNoticeStrip(uiState) {
  const strip = uiState.shadowRoot?.querySelector('.notice-strip');
  if (!strip) return;
  const doc = uiState.shadowRoot.ownerDocument;
  const { activeInfo, companionList, statData } = uiState;
  const completedMap = statData?.剧情?.已完成伴星 || {};
  const atEndOrPs = Boolean(activeInfo?.isPostScript || (!activeInfo?.isPostScript && activeInfo?.nextStep?.isPostScript));
  const newlyUnlocked = getCompanionsUnlockedAtVersion(activeInfo?.activeMainRow?.version || '', companionList, completedMap);
  const totalBroken = (uiState.brokenImageCount || 0) + (uiState.brokenBgPaths?.size || 0);
  const wbState = getSkippedSummariesState();
  uiState.tempWbState = wbState;
  const wbActive = Boolean(wbState?.active);
  const wbRange = wbActive ? formatWbVersionRange(wbState.versions) : '';
  const wbSig = wbActive ? `${(wbState.versions || []).join(',')}:${wbState.uids?.length || 0}` : '0';

  let kind = '';
  let noticeSig = '';
  if (activeInfo?.pendingOffer) {
    kind = 'offer';
    const o = activeInfo.pendingOffer;
    noticeSig = `offer:${o.revision || ''}|${o.stamp || ''}|${o.termCond || ''}`;
  } else if (activeInfo?.activeCompanion) {
    kind = 'companion';
    noticeSig = `comp:${activeInfo.activeCompanion.character}:${activeInfo.activeCompanion.stepIdx || 0}`;
  } else if (atEndOrPs && newlyUnlocked.length > 0 && uiState.view !== 'companions') {
    kind = 'unlock';
    noticeSig = `unlock:${activeInfo?.activeMainRow?.version || ''}:${newlyUnlocked.map((c) => c.character).join(',')}`;
  } else if (totalBroken > 0) {
    kind = 'broken';
    noticeSig = `broken:${totalBroken}`;
  } else if (wbActive) {
    kind = 'temp-wb';
    noticeSig = `temp-wb:${wbSig}`;
  }

  if (!kind) {
    uiState.currentNoticeSig = '';
    strip.replaceChildren();
    strip.hidden = true;
    return;
  }

  const fullSig = `${noticeSig}|b:${totalBroken}|wb:${wbSig}`;
  uiState.currentNoticeSig = fullSig;
  if (uiState.dismissedNoticeSig && uiState.dismissedNoticeSig === fullSig) {
    strip.replaceChildren();
    strip.hidden = true;
    return;
  }

  strip.replaceChildren();
  strip.hidden = false;
  const txt = el(doc, 'div', 'notice-strip-text');
  const actions = el(doc, 'div', 'notice-strip-actions');

  if (kind === 'offer') {
    txt.append(el(doc, 'strong', '', '收到剧情推进建议：'), doc.createTextNode(activeInfo.pendingOffer.termCond || '点击确认后续走向'));
    actions.append(btn(doc, '查看建议', 'notice-strip-btn', 'dock-review-ai-offer'));
  } else if (kind === 'companion') {
    const ch = activeInfo.activeCompanion.character;
    txt.append(el(doc, 'strong', '', `伴星进行中 · ${ch}`), doc.createTextNode('（主线位置已暂存，完成后自动返回）'));
    actions.append(btn(doc, '打开当前卷宗', 'notice-strip-btn', 'locate-current'));
  } else if (kind === 'unlock') {
    const names = newlyUnlocked.map((c) => `${c.character}《${c.title}》`).join('、');
    txt.append(el(doc, 'strong', '', '本版本新解锁伴星：'), doc.createTextNode(names));
    actions.append(btn(doc, '前往伴星支线', 'notice-strip-btn', 'open-companions'));
  } else if (kind === 'broken') {
    txt.append(doc.createTextNode(`当前有 ${totalBroken} 处资源图片加载受限，可尝试切换线路重试。`));
    actions.append(btn(doc, '重试加载', 'notice-strip-btn', 'retry-all-images'));
  } else {
    txt.append(el(doc, 'strong', '', `已临时加载过往梗概 (${wbRange})`), doc.createTextNode('（1 轮对话后自动关闭）'));
    const reopenBtn = btn(doc, '过渡指令', 'notice-wb-inline', 'reopen-jump-handoff');
    reopenBtn.title = '查看或重新填入跳转过渡指令';
    actions.append(reopenBtn, btn(doc, '立即恢复', 'notice-strip-btn', 'clear-temp-wb-summaries'));
  }

  if (kind !== 'temp-wb' && wbActive) {
    const reopenBtn = btn(doc, '过渡指令', 'notice-wb-inline', 'reopen-jump-handoff');
    reopenBtn.title = '查看或重新填入跳转过渡指令';
    actions.append(reopenBtn, btn(doc, `临时梗概 (${wbRange}) · 立即恢复`, 'notice-wb-inline', 'clear-temp-wb-summaries'));
  }
  if (kind !== 'broken' && totalBroken > 0) {
    actions.append(btn(doc, `重试图片 (${totalBroken})`, 'notice-retry-btn', 'retry-all-images'));
  }
  const dismissBtn = btn(doc, '×', 'notice-dismiss-btn', 'dismiss-notice');
  dismissBtn.setAttribute('aria-label', '暂收起提示');
  dismissBtn.title = '本次打开期间暂收起提示';
  actions.append(dismissBtn);

  strip.append(txt, actions);
}

export function renderChrome(uiState) {
  const root = uiState.shadowRoot;
  const scene = root?.querySelector('.scene');
  if (!scene) return;
  const theme = uiState.darkMode ? 'dark' : 'light';
  const displayMode = uiState.displayMode === 'minimal' ? 'minimal' : 'full';
  scene.dataset.view = uiState.view;
  scene.dataset.page = uiState.page;
  scene.dataset.theme = theme;
  scene.dataset.displayMode = displayMode;
  if (root.host) root.host.dataset.theme = theme;
  root.querySelectorAll('dialog.advance-confirm').forEach((dlg) => {
    dlg.dataset.theme = theme;
  });

  const backBtn = root.querySelector('[data-action="nav-back"]');
  if (backBtn) backBtn.hidden = uiState.view === 'atlas' && uiState.page === 'map';

  const regMeta = getRegionMeta(uiState.regionId);
  const crumb = root.querySelector('.crumb');
  if (crumb) {
    crumb.textContent = uiState.view === 'atlas' ? '索拉里斯' : uiState.view === 'companions' ? '伴星支线' : regMeta.name;
  }

  const compBtn = root.querySelector('[data-action="open-companions"]');
  if (compBtn) {
    compBtn.classList.toggle('is-active', uiState.view === 'companions');
    const pendingNew = uiState.companionList.filter((c) => !c.completed && (c.isNewThisVersion || c.unlocked)).length;
    const badge = compBtn.querySelector('.badge-count');
    if (badge) {
      badge.hidden = pendingNew === 0;
      badge.textContent = String(pendingNew);
    }
  }

  const modeBtn = root.querySelector('[data-action="toggle-display-mode"]');
  if (modeBtn) {
    const isMin = displayMode === 'minimal';
    modeBtn.classList.toggle('is-active', isMin);
    modeBtn.setAttribute('aria-pressed', String(isMin));
    modeBtn.title = isMin ? '切换为完整视图' : '切换为简洁模式';
    const fullLbl = modeBtn.querySelector('.btn-label-full');
    const shortLbl = modeBtn.querySelector('.btn-label-short');
    if (fullLbl) fullLbl.textContent = isMin ? '完整视图' : '简洁模式';
    if (shortLbl) shortLbl.textContent = isMin ? '完整' : '简洁';
  }

  const searchBtn = root.querySelector('[data-action="toggle-search"]');
  if (searchBtn) {
    searchBtn.classList.toggle('is-active', Boolean(uiState.searchOpen));
    searchBtn.setAttribute('aria-pressed', String(Boolean(uiState.searchOpen)));
  }

  const helpBtn = root.querySelector('[data-action="open-help-guide"]');
  if (helpBtn) {
    helpBtn.classList.toggle('is-active', Boolean(uiState.helpOpen));
    helpBtn.setAttribute('aria-pressed', String(Boolean(uiState.helpOpen)));
  }

  const themeBtn = root.querySelector('[data-action="toggle-theme"]');
  if (themeBtn) {
    const label = uiState.darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式';
    themeBtn.title = label;
    themeBtn.setAttribute('aria-label', label);
    themeBtn.dataset.themeIcon = uiState.darkMode ? 'sun' : 'moon';
    const sunIcon = themeBtn.querySelector('.icon-sun');
    const moonIcon = themeBtn.querySelector('.icon-moon');
    for (const [icon, hide] of [[sunIcon, !uiState.darkMode], [moonIcon, Boolean(uiState.darkMode)]]) {
      if (!icon) continue;
      if (hide) icon.setAttribute('hidden', '');
      else icon.removeAttribute('hidden');
      icon.classList?.toggle?.('is-hidden', hide);
    }
  }

  const footName = root.querySelector('.footer-name');
  const footSub = root.querySelector('.footer-sub');
  const footTools = root.querySelector('.foot-tools');
  if (footName) {
    footName.textContent = uiState.view === 'atlas' ? '索拉里斯' : uiState.view === 'companions' ? '伴星支线' : regMeta.name;
  }
  if (footSub) {
    footSub.textContent =
      uiState.view === 'atlas'
        ? '选择地区浏览主线与支线轨迹'
        : uiState.view === 'companions'
          ? '独立于主线进度，可在后日谈自由体验'
          : uiState.activeInfo?.displayStr || regMeta.subtitle;
  }
  if (footTools) footTools.hidden = uiState.view === 'companions' || displayMode === 'minimal';

  renderNoticeStrip(uiState);
}
