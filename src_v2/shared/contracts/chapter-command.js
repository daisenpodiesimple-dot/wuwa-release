// 同一卡内的篇章页和原控制台只通过 plot-logic 提交章节变更。
export const CHAPTER_COMMAND = 'wuwa:chapter-command';
export const CHAPTER_WRITE = 'wuwa:chapter-bookmark-write';
export const ADVANCE_OFFER = 'wuwa:chapter-offer';

export function chapterRevision(stat) {
  const plot = stat?.剧情 || {};
  const state = stat?._storyState || {};
  return JSON.stringify([
    state._anchorVer, state.majorVerIdx, state.partIdx, !!state.isPostScript,
    plot.主线进度, plot.章节终止条件, plot.当前长期目标, !!stat?._trans_prompt,
    stat?.指令 || {},
  ]);
}

export function chatStamp(host, floor) {
  const ctx = host.SillyTavern?.getContext?.();
  return JSON.stringify([ctx?.characterId, ctx?.chatId, floor, ctx?.chat?.[floor]?.swipe_id ?? 0]);
}
