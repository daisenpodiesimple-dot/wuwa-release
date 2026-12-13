/**
 * @file feed-time-pager.js
 * @description 动态与论坛共享的 0~48h 时间跨度计算、无损可逆按时间排序开关（联动正文同步）与分块懒加载分页器
 */

import { fxParseGameTime } from './time-quote.js';
import { getMomentsConfig, saveMomentsConfig } from './moments-store.js';
import { getForumConfig, saveForumConfig } from './forum-store.js';
import { syncMomentsToWorldbookIfNeeded } from './worldbook-sync.js';

export const FEED_PAGE_SIZE = 10;
export const MAX_FEED_MINUTES_AGO = 2880; // 48 小时

let momentsLimit = FEED_PAGE_SIZE;
let forumLimit = FEED_PAGE_SIZE;

/**
 * 解析模型输出的 minutesAgo（0~2880 分钟，即刚才至两天前）；
 * 若模型漏填，按自然跨度生成兜底偏移（避免全部挤在当下十几分钟内）。
 */
export function resolveFeedMinutesAgo(rawVal, index = 0, prevOffset = 0) {
  const n = Number(rawVal);
  if (Number.isFinite(n) && n >= 0) {
    return Math.max(0, Math.min(MAX_FEED_MINUTES_AGO, Math.round(n)));
  }
  if (index === 0) {
    return 3 + Math.floor(Math.random() * 75); // 3~77 分钟前
  }
  const step = 55 + Math.floor(Math.random() * 480); // 约 1~9 小时递增跨度
  return Math.min(MAX_FEED_MINUTES_AGO, prevOffset + step);
}

function getPostSortMinutes(post) {
  const parsed = fxParseGameTime(post?.time || '');
  if (parsed && Number.isFinite(parsed.totalMinutes)) {
    return parsed.totalMinutes;
  }
  return null;
}

export function sortPostsNewestFirst(posts) {
  if (!Array.isArray(posts) || posts.length <= 1) return Array.isArray(posts) ? posts.slice() : [];
  return posts
    .map((post, idx) => ({
      post,
      idx,
      gameMin: getPostSortMinutes(post),
      ts: Number(post?.timestamp) || 0,
    }))
    .sort((a, b) => {
      if (a.gameMin !== null && b.gameMin !== null && a.gameMin !== b.gameMin) {
        return b.gameMin - a.gameMin;
      }
      if (a.gameMin !== null && b.gameMin === null) return -1;
      if (a.gameMin === null && b.gameMin !== null) return 1;
      if (a.ts !== b.ts) return b.ts - a.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.post);
}

export function isMomentsSortByTimeEnabled() {
  return Boolean(getMomentsConfig().sort_by_time);
}

export function isForumSortByTimeEnabled() {
  return Boolean(getForumConfig().sort_by_time);
}

export function getOrderedMomentsPosts(posts) {
  const list = Array.isArray(posts) ? posts : [];
  return isMomentsSortByTimeEnabled() ? sortPostsNewestFirst(list) : list;
}

export function getOrderedForumPosts(posts) {
  const list = Array.isArray(posts) ? posts : [];
  return isForumSortByTimeEnabled() ? sortPostsNewestFirst(list) : list;
}

export async function toggleMomentsSortByTime() {
  const next = !isMomentsSortByTimeEnabled();
  await saveMomentsConfig({ sort_by_time: next });
  momentsLimit = FEED_PAGE_SIZE;
  await syncMomentsToWorldbookIfNeeded();
  return next;
}

export async function toggleForumSortByTime() {
  const next = !isForumSortByTimeEnabled();
  await saveForumConfig({ sort_by_time: next });
  forumLimit = FEED_PAGE_SIZE;
  await syncMomentsToWorldbookIfNeeded();
  return next;
}

export function getMomentsPageLimit() { return momentsLimit; }
export function resetMomentsPageLimit() { momentsLimit = FEED_PAGE_SIZE; }
export function ensureMomentsPageForIndex(idx) {
  if (idx >= momentsLimit) {
    momentsLimit = Math.ceil((idx + 1) / FEED_PAGE_SIZE) * FEED_PAGE_SIZE;
  }
}
export function expandMomentsPageLimit(totalCount) {
  if (momentsLimit >= totalCount) return false;
  momentsLimit = Math.min(totalCount, momentsLimit + FEED_PAGE_SIZE);
  return true;
}

export function getForumPageLimit() { return forumLimit; }
export function resetForumPageLimit() { forumLimit = FEED_PAGE_SIZE; }
export function ensureForumPageForIndex(idx) {
  if (idx >= forumLimit) {
    forumLimit = Math.ceil((idx + 1) / FEED_PAGE_SIZE) * FEED_PAGE_SIZE;
  }
}
export function expandForumPageLimit(totalCount) {
  if (forumLimit >= totalCount) return false;
  forumLimit = Math.min(totalCount, forumLimit + FEED_PAGE_SIZE);
  return true;
}

export function buildFeedLazyFooterHtml(shownCount, totalCount, actionAttr) {
  if (totalCount <= 0) return '';
  if (shownCount < totalCount) {
    const remain = totalCount - shownCount;
    return (
      `<div class="fx-feed-more-wrap">` +
        `<button type="button" class="fx-feed-more-btn" ${actionAttr}="load-more">` +
          `继续下滑或点击加载更多（剩余 ${remain} 条）` +
        `</button>` +
      `</div>`
    );
  }
  if (totalCount > FEED_PAGE_SIZE) {
    return `<div class="fx-feed-more-end">已显示全部 ${totalCount} 条</div>`;
  }
  return '';
}
