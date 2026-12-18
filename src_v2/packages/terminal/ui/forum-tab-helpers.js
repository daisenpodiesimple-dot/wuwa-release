/**
 * @file forum-tab-helpers.js
 * @description 索拉论坛模板挂载、shell-header 顶栏协调、舞台/热议与摘要互动弹窗及点击动作分发
 */

import { escHtml, DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { FORUM_CHANNELS, FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostDoc, getHostWin } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { syncForumToWorldbook } from '../core/worldbook-sync.js';
import { getForumStore, markForumNotificationsRead } from '../core/forum-store.js';
import { toggleForumLike, toggleForumPostMainlineSync, deleteForumPost } from '../core/forum-mutations.js';
import { cancelQueuedForumPostTasks } from '../core/forum-engine.js';
import { expandForumPageLimit, resetForumPageLimit } from '../core/feed-time-pager.js';
import { setHeaderState } from './shell/shell-header.js';
import { getCurrentRoute, goBack } from './shell/shell-router.js';
import { resolveViewShowBack } from './shell/nav-topology.js';
import { closeAllHdrPopovers } from './kit/overlay.js';
import { openModal, closeModal, confirmDialog, openLightbox } from './kit/dialog.js';
import { syncChipBarOverflow } from './kit/list-widgets.js';
import { bindHorizontalDragScroll } from './kit/gestures.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';
import { handleForumSheetAction, openRefreshSheet } from './forum-compose-ui.js';
import {
  handleForumDetailAction, getDetailPostId, closePostDetail,
  syncForumPcSplitState, syncForumSelectedCard,
} from './forum-detail-ui.js';
import { handleForumGuessAction } from './forum-guess-ui.js';
import { buildForumSharePayload, openShareToChatModal } from './chat-share-modal.js';
import {
  buildForumGridHtml, buildForumDockHtml, buildForumDigestModalContent, buildForumNotifModalHtml,
  hydrateForumMediaImages,
} from './forum-render.js';
import forumViewHtml from './templates/forum-view.html';

export function mountForumTemplate(p$, doc) {
  if (doc.getElementById('fx-view-forum')) return;
  const holder = doc.createElement('div');
  holder.innerHTML = forumViewHtml;
  const tplDiscoverCell = holder.querySelector('#fx-tpl-forum-discover-cell');
  const tplHdrBtns = holder.querySelector('#fx-tpl-forum-hdr-btns');
  const tplPopover = holder.querySelector('#fx-tpl-forum-popover');
  const tplViews = holder.querySelector('#fx-tpl-forum-views');

  if (tplDiscoverCell) {
    p$('#fx-view-discover .fx-discover-empty').remove();
    const $list = p$('#fx-view-discover .fx-discover-list');
    if ($list.length) $list.append(tplDiscoverCell.innerHTML);
    else p$('#fx-view-discover').append(`<div class="fx-discover-list">${tplDiscoverCell.innerHTML}</div>`);
  }
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-forum').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');
}

let backBtnTriggered = false;
let backBtnResetTid = null;

function clearBackBtnFlag() {
  if (backBtnResetTid) { clearTimeout(backBtnResetTid); backBtnResetTid = null; }
  backBtnTriggered = false;
}

export function markForumBackButtonClick() {
  clearBackBtnFlag();
  backBtnTriggered = true;
  backBtnResetTid = setTimeout(() => { backBtnResetTid = null; backBtnTriggered = false; }, 0);
}

function hasOpenForumOverlay(doc) {
  if (!doc?.getElementById) return false;
  return ['fx-frm-lightbox', 'fx-frm-persona-sheet', 'fx-frm-compose-sheet', 'fx-frm-refresh-sheet']
    .some((id) => doc.getElementById(id)?.classList?.contains?.('is-open'));
}

function exitForumToParentRoute() {
  if (getDetailPostId()) closePostDetail();
  return Boolean(goBack({ skipOnBack: true }));
}

export function applyForumHeaderChrome({ activeForum, syncForumScrollHeader, onBack }) {
  const routeId = getCurrentRoute()?.routeId;
  if (routeId && routeId !== 'discover:forum') return;
  if (uiState.activeRootTab !== 'discover' || uiState.activeDiscoverSubView !== 'forum' || uiState.activeOverlayView) return;

  const pcSplit = syncForumPcSplitState();
  if (pcSplit) {
    const ch = FORUM_CHANNEL_MAP[activeForum];
    setHeaderState({
      title: ch ? ch.name : '索拉论坛',
      immersiveCls: '',
      panelCls: '',
      showBack: resolveViewShowBack('discover:forum'),
      visibleSelectors: ['#fx-forum-plus-btn'],
      searchPair: null,
      onBack: () => {
        const fromBtn = backBtnTriggered;
        clearBackBtnFlag();
        if (hasOpenForumOverlay(getHostDoc())) {
          return typeof onBack === 'function' ? Boolean(onBack()) : false;
        }
        if (fromBtn) return exitForumToParentRoute();
        if (getDetailPostId()) return typeof onBack === 'function' ? Boolean(onBack()) : false;
        return exitForumToParentRoute();
      },
    });
    return;
  }

  const detailId = getDetailPostId();
  const inDetail = Boolean(detailId);
  const post = inDetail ? getForumStore().posts.find((x) => x.id === detailId) : null;
  const ch = inDetail ? FORUM_CHANNEL_MAP[post?.forum] : FORUM_CHANNEL_MAP[activeForum];

  setHeaderState({
    title: inDetail ? (ch ? ch.name : '帖子详情') : (ch ? ch.name : '索拉论坛'),
    immersiveCls: 'fx-forum-immersive',
    panelCls: inDetail ? 'fx-forum-in-detail' : '',
    showBack: inDetail || activeForum !== 'all' || resolveViewShowBack('discover:forum'),
    visibleSelectors: inDetail ? [] : ['#fx-forum-search-btn', '#fx-forum-plus-btn'],
    searchPair: inDetail ? null : ['#fx-forum-search-btn', '#fx-frm-search-bar'],
    onBack: typeof onBack === 'function' ? onBack : undefined,
  });
  syncForumScrollHeader?.(true);
}

export function renderForumStageView(p$, unlockStatus, store, forumState, syncChrome) {
  const $view = p$('#fx-view-forum');
  const $stage = p$('#fx-frm-stage');
  if (forumState.activeForum !== 'all' && !unlockStatus[forumState.activeForum]?.unlocked) forumState.activeForum = 'all';
  const isHero = forumState.activeForum !== 'all';

  $view.attr('data-forum', forumState.activeForum);
  $stage.toggleClass('is-hero', isHero);
  $view.find('.fx-frm-atmo-layer').each(function () {
    p$(this).toggleClass('is-active', p$(this).attr('data-atmo') === forumState.activeForum);
  });
  hydrateForumMediaImages(p$('#fx-frm-grid').html(buildForumGridHtml(unlockStatus, store.unreadByForum, forumState.activeForum))[0]);
  p$('#fx-frm-pc-all-btn').toggleClass('is-active', !isHero).attr('aria-pressed', String(!isHero));

  if (isHero) {
    const ch = FORUM_CHANNEL_MAP[forumState.activeForum] || FORUM_CHANNELS[0];
    p$('#fx-frm-hero-avatar').attr('class', `fx-frm-hero-avatar fx-frm-logo-orb ${ch.orbClass}`);
    const imgEl = p$('#fx-frm-hero-avatar-img')[0];
    if (imgEl) {
      imgEl.dataset.origSrc = ch.logoUrl;
      imgEl.src = fxResolveEmojiRenderSrc(ch.logoUrl);
      imgEl.alt = ch.name;
      bindEmojiImgEvents(imgEl);
    }
    p$('#fx-frm-hero-title').text(ch.name);
    p$('#fx-frm-hero-desc').text(ch.desc);
    const infoEl = p$('#fx-frm-hero-info')[0];
    if (infoEl) { infoEl.style.animation = 'none'; void infoEl.offsetWidth; infoEl.style.animation = ''; }
  }
  const allPillHtml = `<button type="button" class="fx-frm-dock-pill fx-frm-dock-all${isHero ? '' : ' is-active'}" data-frm-action="select-forum" data-forum="all"><span>全部</span></button>`;
  hydrateForumMediaImages(p$('#fx-frm-hero-dock').html(allPillHtml + buildForumDockHtml(forumState.activeForum, unlockStatus))[0]);
  syncChrome();
}

export function wireHotChipsBar(doc, forumState, parentStore) {
  let hotStore = null;
  const clearHot = () => { hotStore?.dispose?.(); hotStore = null; };
  parentStore?.add?.(clearHot);

  return () => {
    const barEl = doc.getElementById('fx-frm-hot-chip-bar');
    const scrollEl = barEl?.querySelector?.('.fx-chip-scroll');
    const expandBtn = barEl?.querySelector?.('.fx-chip-expand');
    clearHot();
    if (!scrollEl || !expandBtn) return;
    hotStore = new DisposableStore();
    syncChipBarOverflow(scrollEl, expandBtn, { expanded: forumState.hotExpanded, scrollLeft: forumState.hotScrollLeft });
    bindHorizontalDragScroll(scrollEl, {
      disposables: hotStore,
      onScroll: () => { if (!forumState.hotExpanded) forumState.hotScrollLeft = scrollEl.scrollLeft; },
    });
  };
}

export function bindForumSearchBar(doc, store, { onSearch }) {
  const btnEl = doc.getElementById('fx-forum-search-btn');
  const barEl = doc.getElementById('fx-frm-search-bar');
  const inputEl = doc.getElementById('fx-frm-search-input');
  const clearEl = doc.getElementById('fx-frm-search-clear');
  if (!btnEl || !barEl || !inputEl) return;
  const syncClear = () => { if (clearEl?.style) clearEl.style.display = inputEl.value ? 'inline' : 'none'; };
  const fire = (q) => { resetForumPageLimit(); onSearch?.(String(q || '')); syncForumSelectedCard(); };
  let [focusTid, searchTid] = [null, null];
  const clearFocusTid = () => { if (focusTid) { clearTimeout(focusTid); focusTid = null; } };
  const clearSearchTid = () => { if (searchTid) { clearTimeout(searchTid); searchTid = null; } };
  store.add(clearFocusTid);
  store.add(clearSearchTid);
  store.add(clearBackBtnFlag);
  const backBtn = doc.getElementById('fx-back-btn');
  if (backBtn) store.listen(backBtn, 'click', () => markForumBackButtonClick(), true);
  const hw = getHostWin();
  if (hw?.addEventListener) {
    store.listen(hw, 'resize', () => {
      if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum' && !uiState.activeOverlayView) {
        syncForumPcSplitState();
      }
    });
  }

  store.listen(btnEl, 'click', (e) => {
    e.stopPropagation();
    closeAllHdrPopovers(false);
    const willOpen = !barEl.classList.contains('is-open');
    barEl.classList.toggle('is-open', willOpen);
    btnEl.classList.toggle('is-active', willOpen);
    clearFocusTid();
    if (willOpen) {
      focusTid = setTimeout(() => { focusTid = null; try { inputEl.focus?.(); } catch { /* ignore */ } }, 180);
    } else {
      clearSearchTid();
      const had = Boolean(inputEl.value);
      inputEl.value = '';
      syncClear();
      if (had) fire('');
    }
  });
  store.listen(inputEl, 'input', () => {
    syncClear();
    clearSearchTid();
    const val = String(inputEl.value || '');
    if (val === '') { fire(''); return; }
    searchTid = setTimeout(() => { searchTid = null; fire(inputEl.value); }, 150);
  });
  store.listen(inputEl, 'keydown', (e) => {
    if (e.key === 'Enter') { clearSearchTid(); fire(inputEl.value); }
  });
  if (clearEl) {
    store.listen(clearEl, 'click', () => {
      clearSearchTid();
      inputEl.value = ''; syncClear(); fire('');
      try { inputEl.focus?.(); } catch { /* ignore */ }
    });
  }
}

export function openForumDigestDialog() {
  const { meta, html } = buildForumDigestModalContent();
  openModal({
    id: 'fx-frm-digest-modal',
    title: '正文可见论坛摘要',
    maxWidth: '372px',
    bodyHtml: `${meta ? `<div class="fx-frm-modal-sub">${escHtml(meta)}</div>` : ''}<div class="fx-form-stack">${html}</div>`,
  });
}

export async function openForumNotifDialog({ onJumpPost, onAfterRead, parentStore }) {
  const modalStore = new DisposableStore();
  parentStore?.add?.(() => modalStore.dispose());
  const modal = openModal({
    id: 'fx-frm-notif-modal',
    title: '收到的互动',
    maxWidth: '372px',
    bodyHtml: `<div class="fx-form-stack">${buildForumNotifModalHtml()}</div>`,
    disposables: modalStore,
  });
  if (modal?.el) {
    modalStore.listen(modal.el, 'click', (ev) => {
      const row = asElement(ev.target)?.closest?.('[data-frm-jump-post]');
      if (!row) return;
      const pid = row.getAttribute('data-frm-jump-post');
      closeModal('fx-frm-notif-modal');
      if (pid) onJumpPost?.(pid);
    });
  }
  await markForumNotificationsRead();
  onAfterRead?.();
  uiHooks.updateDiscoverBadge();
}

export async function handleForumViewClick(ev, ctx) {
  const { doc, store, forumState, syncHotChipsFn, renderForumView, renderForumFeed, renderForumDetail, doOpenPostDetail, doClosePostDetail, selectForumWithMotion, showForumToast } = ctx;
  const target = asElement(ev.target);
  const lbBox = target?.closest?.('[data-mom-open-lightbox]');
  if (lbBox) {
    ev.stopPropagation();
    const src = lbBox.querySelector('.fx-photo-img')?.getAttribute('src');
    if (src) openLightbox({ id: 'fx-frm-lightbox', src, caption: lbBox.getAttribute('data-mom-caption') || '', disposables: store });
    return;
  }
  const actEl = target?.closest?.('[data-frm-action], #fx-frm-hot-chip-bar [data-action]');
  if (!actEl) return;
  const act = actEl.getAttribute('data-frm-action') || actEl.getAttribute('data-action');

  if (await handleForumSheetAction(act, actEl, ev, {
    activeForum: forumState.activeForum,
    onPostCreated: (post, isReplyQueued = false) => {
      if (isReplyQueued) { renderForumDetail(false, doClosePostDetail); return; }
      renderForumView();
      doOpenPostDetail(post.id, false);
      showForumToast('帖子已发布');
    },
  })) return;
  if (await handleForumDetailAction(act, actEl, ev, { onRefreshFeed: () => renderForumFeed(false), onToast: showForumToast })) return;
  if (act === 'load-more') {
    if (expandForumPageLimit(forumState.filteredTotal || 0)) {
      (ctx.appendForumFeedPage || renderForumFeed)(false);
      syncForumSelectedCard();
    }
    return;
  }
  if (act === 'toggle-hot-expand') {
    const chipsEl = doc.querySelector('#fx-frm-hot-chip-bar .fx-chip-scroll');
    if (chipsEl && !forumState.hotExpanded) forumState.hotScrollLeft = chipsEl.scrollLeft;
    forumState.hotExpanded = !forumState.hotExpanded;
    doc.getElementById('fx-frm-hot-chip-bar')?.classList?.toggle?.('is-expanded', forumState.hotExpanded);
    syncHotChipsFn?.();
    actEl.setAttribute('title', forumState.hotExpanded ? '收起热议' : '展开全部热议');
    actEl.setAttribute('aria-expanded', forumState.hotExpanded ? 'true' : 'false');
    if (chipsEl && !forumState.hotExpanded) chipsEl.scrollLeft = forumState.hotScrollLeft;
    return;
  }
  if (await handleForumGuessAction(act, actEl, ev, {
    getDetailPostId,
    onUpdated: () => { renderForumFeed(false); if (getDetailPostId()) renderForumDetail(false, doClosePostDetail); },
  })) return;

  if (act === 'select-forum') selectForumWithMotion(actEl.getAttribute('data-forum') || 'all', actEl);
  else if (act === 'pick-hotword') { const w = actEl.getAttribute('data-word') || ''; if (w) openRefreshSheet(w); }
  else if (act === 'open-post') doOpenPostDetail(actEl.getAttribute('data-id'), false);
  else if (act === 'open-post-reply') { ev.stopPropagation(); doOpenPostDetail(actEl.getAttribute('data-id'), true); }
  else if (act === 'share-post') {
    ev.stopPropagation();
    const pid = actEl.getAttribute('data-id');
    const post = pid ? getForumStore().posts.find((x) => x && x.id === pid) : null;
    if (post) {
      openShareToChatModal(buildForumSharePayload(post), {
        returnToForum: true,
        forumListScrollTop: (doc.getElementById('fx-frm-sheet')?.scrollTop || doc.getElementById('fx-frm-scroll')?.scrollTop || 0),
        forumDetailPostId: getDetailPostId(),
        forumDetailScrollTop: doc.getElementById('fx-frm-detail-scroll')?.scrollTop || 0,
      });
    }
  } else if (act === 'like-post') {
    ev.stopPropagation();
    const pid = actEl.getAttribute('data-id');
    if (!pid) return;
    await toggleForumLike({ postId: pid });
    if (getDetailPostId() === pid) renderForumDetail(false, doClosePostDetail);
    if (typeof ctx.patchForumLikeInPlace === 'function') ctx.patchForumLikeInPlace(pid);
    else renderForumFeed(false);
  } else if (act === 'toggle-sync') {
    ev.stopPropagation();
    const pid = actEl.getAttribute('data-id');
    if (!pid) return;
    const excluded = await toggleForumPostMainlineSync(pid);
    syncForumToWorldbook().catch(() => {});
    if (getDetailPostId() === pid) renderForumDetail(false, doClosePostDetail);
    if (typeof ctx.refreshForumSyncChipsInPlace === 'function') ctx.refreshForumSyncChipsInPlace();
    else renderForumFeed(false);
    showForumToast(excluded ? '已排除出正文同步' : '已恢复正文同步');
  } else if (act === 'delete-post') {
    ev.stopPropagation();
    const pid = actEl.getAttribute('data-id');
    if (!pid || !(await confirmDialog({ title: '删除帖子', message: '确定删除这篇帖子吗？', confirmText: '删除', danger: true }))) return;
    cancelQueuedForumPostTasks(pid);
    await deleteForumPost(pid);
    if (getDetailPostId() === pid) doClosePostDetail();
    syncForumToWorldbook().catch(() => {});
    renderForumView();
  }
}
