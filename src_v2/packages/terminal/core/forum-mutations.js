/**
 * @file forum-mutations.js
 * @description 索拉论坛写入操作层：玩家发帖/回帖/点赞/删帖删评、AI 生成落盘与正文话题种子队列维护
 */

import { apiGetLastMessageId } from './host-env.js';
import { withStoreLock, uiHooks } from './state.js';
import { getCurrentGameTime } from './time-quote.js';
import { deleteMomentMedia } from './moments-media.js';
import {
  FORUM_CHANNEL_MAP,
  normalizeForumIp,
  resolveForumIdFromHint,
} from '../data/forum-config.js';
import { resolveFeedMinutesAgo } from './feed-time-pager.js';
import {
  makeUniqueForumId,
  getForumStore,
  saveForumStore,
  shiftForumGameTime,
} from './forum-store.js';

export async function addPlayerForumPost({
  forum, title, text, author, ip, place = '', scene = '', imageId = '', imageCaption = '',
}) {
  if (!FORUM_CHANNEL_MAP[forum]) throw new Error('请选择有效的论坛');
  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanText = String(text || '').trim().slice(0, 1200);
  const cleanImgId = String(imageId || '').trim();
  const cleanScene = cleanImgId ? '' : String(scene || '').trim().slice(0, 160);
  if (!cleanTitle) throw new Error('请填写帖子标题');
  if (!cleanText && !cleanImgId && !cleanScene) throw new Error('请填写正文或添加配图');

  const post = {
    id: makeUniqueForumId('frm'),
    forum,
    title: cleanTitle,
    author: String(author || '').trim().slice(0, 20) || '匿名共鸣者',
    authorRoleKey: '',
    isPlayer: true,
    ip: normalizeForumIp(forum, ip),
    time: getCurrentGameTime(),
    timestamp: Date.now(),
    floorId: Math.max(0, apiGetLastMessageId()),
    text: cleanText,
    place: String(place || '').trim().slice(0, 60),
    scene: cleanScene,
    imageId: cleanImgId,
    imageCaption: cleanImgId ? String(imageCaption || '').trim().slice(0, 160) : '',
    likes: 0,
    liked: false,
    excludeFromMainline: false,
    replies: [],
  };

  await withStoreLock(async () => {
    const s = getForumStore();
    s.posts.unshift(post);
    await saveForumStore(s);
  });
  return post;
}

export async function addPlayerForumReply({
  postId, text, author, ip, floorId = '', replyTo = '',
}) {
  const cleanText = String(text || '').trim().slice(0, 500);
  if (!cleanText) throw new Error('请输入回复内容');
  let created = null;
  let targetForum = '';
  await withStoreLock(async () => {
    const s = getForumStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) throw new Error('未找到该帖子');
    targetForum = post.forum;
    const nowTime = getCurrentGameTime();
    const cleanAuthor = String(author || '').trim().slice(0, 20) || '匿名共鸣者';
    const cleanIp = normalizeForumIp(post.forum, ip);
    if (!Array.isArray(post.replies)) post.replies = [];

    if (floorId) {
      const fl = post.replies.find((r) => r && r.id === floorId);
      if (!fl) throw new Error('未找到对应楼层');
      if (!Array.isArray(fl.subs)) fl.subs = [];
      created = {
        id: makeUniqueForumId('fs'),
        author: cleanAuthor,
        authorRoleKey: '',
        isPlayer: true,
        replyTo: String(replyTo || fl.author || '').trim().slice(0, 24),
        ip: cleanIp,
        time: nowTime,
        timestamp: Date.now(),
        likes: 0,
        liked: false,
        text: cleanText,
      };
      fl.subs.push(created);
    } else {
      const maxFloor = post.replies.reduce((mx, r) => Math.max(mx, Number(r.floor) || 1), 1);
      created = {
        id: makeUniqueForumId('fr'),
        floor: maxFloor + 1,
        author: cleanAuthor,
        authorRoleKey: '',
        isPlayer: true,
        ip: cleanIp,
        time: nowTime,
        timestamp: Date.now(),
        likes: 0,
        liked: false,
        text: cleanText,
        subs: [],
      };
      post.replies.push(created);
    }
    await saveForumStore(s);
  });
  return { created, forum: targetForum };
}

export async function toggleForumLike({ postId, floorId = '', subId = '' }) {
  let result = null;
  await withStoreLock(async () => {
    const s = getForumStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return;
    let target = post;
    if (floorId) {
      const fl = (post.replies || []).find((r) => r && r.id === floorId);
      if (!fl) return;
      target = subId ? (fl.subs || []).find((x) => x && x.id === subId) : fl;
      if (!target) return;
    }
    target.liked = !target.liked;
    target.likes = Math.max(0, (Number(target.likes) || 0) + (target.liked ? 1 : -1));
    result = { liked: target.liked, likes: target.likes };
    await saveForumStore(s);
  });
  return result;
}

export async function toggleForumPostMainlineSync(postId) {
  let excluded = false;
  await withStoreLock(async () => {
    const s = getForumStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return;
    post.excludeFromMainline = !post.excludeFromMainline;
    excluded = Boolean(post.excludeFromMainline);
    await saveForumStore(s);
  });
  return excluded;
}

export async function deleteForumPost(postId) {
  let removedImageId = '';
  await withStoreLock(async () => {
    const s = getForumStore();
    const target = s.posts.find((p) => p && p.id === postId);
    if (target?.imageId) removedImageId = target.imageId;
    s.posts = s.posts.filter((p) => p && p.id !== postId);
    s.notifications = (s.notifications || []).filter((n) => n && n.postId !== postId);
    await saveForumStore(s);
  });
  if (removedImageId) await deleteMomentMedia(removedImageId);
}

export async function deleteForumReply(postId, floorId, subId = '') {
  await withStoreLock(async () => {
    const s = getForumStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post || !Array.isArray(post.replies)) return;
    if (subId) {
      const fl = post.replies.find((r) => r && r.id === floorId);
      if (fl && Array.isArray(fl.subs)) fl.subs = fl.subs.filter((x) => x && x.id !== subId);
    } else {
      post.replies = post.replies.filter((r) => r && r.id !== floorId);
    }
    await saveForumStore(s);
  });
}

export async function applyAiForumFeed(plan, parsed, { markUnread = false } = {}) {
  let addedCount = 0;
  let firstPost = null;
  await withStoreLock(async () => {
    const s = getForumStore();
    const baseTime = plan.worldCtx?.time || getCurrentGameTime();
    const floorId = plan.worldCtx?.floorId ?? Math.max(0, apiGetLastMessageId());
    const rawList = Array.isArray(parsed?.posts) ? parsed.posts : [];
    let prevOff = 0;
    const list = rawList
      .map((it, idx) => {
        const minAgo = resolveFeedMinutesAgo(it.minutesAgo, idx, prevOff);
        prevOff = minAgo;
        return { ...it, _minAgo: minAgo };
      })
      .sort((a, b) => a._minAgo - b._minAgo);
    const newEntries = [];
    const baseTs = Date.now();

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const accOffsetMin = item._minAgo;
      const postTime = shiftForumGameTime(baseTime, -accOffsetMin);
      const postTs = baseTs - accOffsetMin * 60000;
      const replySpan = Math.max(4, Math.floor(accOffsetMin * 0.75));
      const avgStep = Math.max(2, Math.floor(replySpan / Math.max(2, (item.replies?.length || 1) + 1)));
      let replyMinOffset = 1;
      const replies = (item.replies || []).map((r, ri) => {
        replyMinOffset += Math.max(1, Math.floor(avgStep * (0.5 + Math.random() * 0.8)));
        const rTime = shiftForumGameTime(postTime, Math.min(accOffsetMin, replyMinOffset));
        let subMinOffset = replyMinOffset;
        const subs = (r.subs || []).map((sub, si) => {
          subMinOffset += 1 + Math.floor(Math.random() * 3);
          return {
            id: makeUniqueForumId('fs'),
            author: sub.author,
            authorRoleKey: sub.roleKey || '',
            isPlayer: false,
            replyTo: sub.replyTo || r.author,
            ip: sub.ip,
            time: shiftForumGameTime(postTime, Math.min(accOffsetMin, subMinOffset)),
            timestamp: postTs + (ri + 1) * 5000 + (si + 1) * 1000,
            likes: sub.likes || 0,
            liked: false,
            text: sub.text,
          };
        });
        return {
          id: makeUniqueForumId('fr'),
          floor: ri + 2,
          author: r.author,
          authorRoleKey: r.roleKey || '',
          isPlayer: false,
          ip: r.ip,
          time: rTime,
          timestamp: postTs + (ri + 1) * 5000,
          likes: r.likes || 0,
          liked: false,
          text: r.text,
          subs,
        };
      });

      const entry = {
        id: makeUniqueForumId('frm'),
        forum: item.forum,
        title: item.title,
        author: item.author,
        authorRoleKey: item.roleKey || '',
        isPlayer: false,
        ip: item.ip,
        time: postTime,
        timestamp: postTs,
        floorId,
        text: item.text,
        place: item.place || '',
        scene: item.scene || '',
        imageId: '',
        imageCaption: '',
        likes: item.likes || 0,
        liked: false,
        excludeFromMainline: false,
        replies,
      };
      newEntries.push(entry);
      if (!firstPost) firstPost = entry;
    }

    if (newEntries.length > 0) {
      s.posts = [...newEntries, ...s.posts].slice(0, 60);
      addedCount = newEntries.length;
      if (markUnread) {
        s.unreadCount = (s.unreadCount || 0) + addedCount;
        newEntries.forEach((p) => {
          if (FORUM_CHANNEL_MAP[p.forum]) s.unreadByForum[p.forum] = (s.unreadByForum[p.forum] || 0) + 1;
        });
      }
    }

    if (parsed?.hotWords && typeof parsed.hotWords === 'object') {
      Object.entries(parsed.hotWords).forEach(([fid, words]) => {
        if (FORUM_CHANNEL_MAP[fid] && Array.isArray(words) && words.length > 0) {
          s.hotWords[fid] = words.slice(0, 5);
        }
      });
    }

    const consumedHashes = new Set((plan.seeds || []).map((sd) => sd.hash).filter(Boolean));
    if (consumedHashes.size > 0) {
      s.pendingSeeds = (s.pendingSeeds || []).filter((sd) => !consumedHashes.has(sd.hash));
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
    await saveForumStore(s);
  });
  if (markUnread && addedCount > 0) {
    const chName = FORUM_CHANNEL_MAP[firstPost?.forum]?.name || '索拉论坛';
    uiHooks.showBallNotify?.({
      kind: 'forum',
      title: chName,
      body: firstPost?.title ? `新帖：${firstPost.title}` : `收到 ${addedCount} 条新帖子`,
      targetType: 'forum',
    });
  }
  return { addedCount, firstPost };
}

export async function applyAiForumReplies(plan, parsed, { markUnread = false } = {}) {
  let addedFloors = 0;
  let addedSubs = 0;
  let addedLikes = 0;
  let playerReplyLikes = 0;
  let elapsedMinutes = 0;
  let nextWorldTime = '';
  await withStoreLock(async () => {
    const s = getForumStore();
    const post = s.posts.find((p) => p && p.id === plan.targetPostId);
    if (!post) return;
    if (!Array.isArray(post.replies)) post.replies = [];
    const baseTime = plan.worldCtx?.time || getCurrentGameTime();
    const nowTs = Date.now();

    const newFloorsArr = Array.isArray(parsed?.newFloors) ? parsed.newFloors : [];
    const appendSubsArr = Array.isArray(parsed?.appendSubs) ? parsed.appendSubs : [];
    const likeFloorsArr = Array.isArray(parsed?.likeFloors) ? parsed.likeFloors : [];
    const likeSubsArr = Array.isArray(parsed?.likeSubs) ? parsed.likeSubs : [];
    const deltaLikes = Math.max(0, Math.min(120, Number(parsed?.addLikes) || 0));

    const hasAnyActivity = deltaLikes > 0 || newFloorsArr.length > 0 || appendSubsArr.length > 0 || likeFloorsArr.length > 0 || likeSubsArr.length > 0;
    elapsedMinutes = hasAnyActivity ? Math.max(1, Math.min(5, Math.round(Number(parsed?.elapsedMinutes) || 2))) : 0;
    nextWorldTime = elapsedMinutes > 0 ? shiftForumGameTime(baseTime, elapsedMinutes) : '';
    if (deltaLikes > 0) { post.likes = (Number(post.likes) || 0) + deltaLikes; addedLikes = deltaLikes; }

    for (const lf of likeFloorsArr) {
      const fl = post.replies.find((r) => r && r.id === lf.floorId);
      if (fl && lf.add > 0) { fl.likes = (Number(fl.likes) || 0) + lf.add; if (fl.isPlayer) playerReplyLikes += lf.add; }
    }
    for (const ls of likeSubsArr) {
      const fl = post.replies.find((r) => r && r.id === ls.floorId);
      const sub = fl && (fl.subs || []).find((x) => x && x.id === ls.subId);
      if (sub && ls.add > 0) { sub.likes = (Number(sub.likes) || 0) + ls.add; if (sub.isPlayer) playerReplyLikes += ls.add; }
    }

    const totalNewItems = Math.max(1, newFloorsArr.length + appendSubsArr.length);
    let itemSeq = 0;
    const nextItemTime = () => {
      itemSeq++;
      if (elapsedMinutes <= 1) return nextWorldTime || baseTime;
      return shiftForumGameTime(baseTime, Math.max(1, Math.min(elapsedMinutes, Math.ceil((itemSeq / totalNewItems) * elapsedMinutes))));
    };
    const pushNotif = (actor, text, time) => {
      s.notifications.unshift({
        id: makeUniqueForumId('fn'), postId: post.id, forum: post.forum, actor,
        text: String(text || '').slice(0, 60), postTitle: post.title.slice(0, 26), time, read: !markUnread,
      });
    };

    let maxFloor = post.replies.reduce((mx, r) => Math.max(mx, Number(r.floor) || 1), 1);
    newFloorsArr.forEach((r, idx) => {
      maxFloor += 1;
      const flTime = nextItemTime();
      const flObj = {
        id: makeUniqueForumId('fr'), floor: maxFloor, author: r.author, authorRoleKey: r.roleKey || '',
        isPlayer: false, ip: r.ip, time: flTime, timestamp: nowTs + idx * 1000, likes: r.likes || 0, liked: false, text: r.text,
        subs: (r.subs || []).map((sub, si) => ({
          id: makeUniqueForumId('fs'), author: sub.author, authorRoleKey: sub.roleKey || '', isPlayer: false,
          replyTo: sub.replyTo || r.author, ip: sub.ip, time: nextWorldTime || flTime,
          timestamp: nowTs + idx * 1000 + (si + 1) * 100, likes: sub.likes || 0, liked: false, text: sub.text,
        })),
      };
      post.replies.push(flObj);
      addedFloors += 1;
      addedSubs += flObj.subs.length;
      if (post.isPlayer) pushNotif(flObj.author, flObj.text, flTime);
    });

    appendSubsArr.forEach((sub, idx) => {
      const fl = post.replies.find((r) => r && r.id === sub.floorId) || post.replies[post.replies.length - 1];
      if (!fl) return;
      if (!Array.isArray(fl.subs)) fl.subs = [];
      const subTime = nextItemTime();
      const subObj = {
        id: makeUniqueForumId('fs'), author: sub.author, authorRoleKey: sub.roleKey || '', isPlayer: false,
        replyTo: sub.replyTo || fl.author, ip: sub.ip, time: subTime,
        timestamp: nowTs + 20000 + idx * 500, likes: sub.likes || 0, liked: false, text: sub.text,
      };
      fl.subs.push(subObj);
      addedSubs += 1;
      if (post.isPlayer || fl.isPlayer || (s.persona?.nickname && subObj.replyTo === s.persona.nickname)) {
        pushNotif(subObj.author, subObj.text, subTime);
      }
    });

    if (playerReplyLikes > 0) pushNotif('网友', `赞了你的评论（+${playerReplyLikes}）`, nextWorldTime || baseTime);

    if (markUnread && (addedFloors > 0 || addedSubs > 0 || playerReplyLikes > 0)) {
      s.unreadCount = (s.unreadCount || 0) + 1;
      if (FORUM_CHANNEL_MAP[post.forum]) s.unreadByForum[post.forum] = (s.unreadByForum[post.forum] || 0) + 1;
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
    await saveForumStore(s);
  });
  if (markUnread && (addedFloors > 0 || addedSubs > 0 || playerReplyLikes > 0)) {
    uiHooks.showBallNotify?.({
      kind: 'forum',
      title: '索拉论坛',
      body: addedFloors + addedSubs > 0 ? '有人回复了你关注的帖子' : '你的评论收到了新点赞',
      targetType: 'forum',
    });
  }
  return { addedFloors, addedSubs, addedLikes, playerReplyLikes, elapsedMinutes, nextWorldTime };
}

export async function enqueueForumSeeds(seedItems = []) {
  if (!Array.isArray(seedItems) || seedItems.length === 0) return 0;
  let added = 0;
  await withStoreLock(async () => {
    const s = getForumStore();
    const seen = new Set((s.pendingSeeds || []).map((x) => x.hash));
    for (const item of seedItems) {
      const topic = String(item?.topic || '').trim().slice(0, 40);
      if (!topic || !item.hash || seen.has(item.hash)) continue;
      seen.add(item.hash);
      s.pendingSeeds.push({
        hash: item.hash,
        forum: resolveForumIdFromHint(item.forum || ''),
        topic,
        floorId: typeof item.floorId === 'number' ? item.floorId : -1,
        time: item.time || getCurrentGameTime(),
      });
      added++;
    }
    if (added > 0) await saveForumStore(s);
  });
  return added;
}

export async function dismissForumSeed(hash) {
  if (!hash) return;
  await withStoreLock(async () => {
    const s = getForumStore();
    const next = (s.pendingSeeds || []).filter((x) => x && x.hash !== hash);
    if (next.length !== (s.pendingSeeds || []).length) {
      s.pendingSeeds = next;
      await saveForumStore(s);
    }
  });
}

export async function reconcileForumSeeds(validHashesByFloor, scanStart, lastId) {
  await withStoreLock(async () => {
    const s = getForumStore();
    if (!Array.isArray(s.pendingSeeds) || s.pendingSeeds.length === 0) return;
    const next = s.pendingSeeds.filter((sd) => {
      if (typeof sd.floorId !== 'number' || sd.floorId < 0) return true;
      if (sd.floorId > lastId) return false;
      if (sd.floorId >= scanStart) return Boolean(validHashesByFloor.get(sd.floorId)?.has(sd.hash));
      return true;
    });
    if (next.length !== s.pendingSeeds.length) {
      s.pendingSeeds = next;
      await saveForumStore(s);
    }
  });
}
