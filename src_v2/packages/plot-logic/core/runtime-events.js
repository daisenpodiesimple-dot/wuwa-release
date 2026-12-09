/**
 * @file runtime-events.js
 * @description plot-logic 运行时事件总线与待确认 AI 推进建议状态管理
 */

const runtimeListeners = new Set();
let pendingAiOffer = null;
let storyStateEpoch = 1;

/**
 * 获取单调递增的剧情状态纪元号（供 UI 替代全量 JSON.stringify 变更检测）
 * @returns {number}
 */
export function getStoryStateEpoch() {
  return storyStateEpoch;
}

/**
 * 递增剧情状态纪元号
 * @returns {number}
 */
export function bumpStoryStateEpoch() {
  storyStateEpoch += 1;
  return storyStateEpoch;
}

/**
 * 卸载/热重载时清理全部运行时订阅与挂起建议状态
 */
export function resetRuntimeEvents() {
  runtimeListeners.clear();
  pendingAiOffer = null;
}

/**
 * 订阅 plot-logic 运行时事件（state-updated / ai-offer / story-map-updated / temp-summaries-changed）
 * @param {(event: Record<string, any>) => void} listener
 * @returns {() => void} 退订函数
 */
export function subscribeRuntimeEvents(listener) {
  if (typeof listener !== 'function') return () => {};
  runtimeListeners.add(listener);
  return () => {
    runtimeListeners.delete(listener);
  };
}

/**
 * 派发 plot-logic 运行时事件
 * @param {'state-updated' | 'ai-offer' | 'story-map-updated' | 'temp-summaries-changed' | 'chat-changed'} type
 * @param {Record<string, any>} [payload={}]
 */
export function emitRuntimeEvent(type, payload = {}) {
  const event = { type, ...payload, payload };
  for (const fn of [...runtimeListeners]) {
    try {
      fn(event);
    } catch (err) {
      console.warn('[StoryCtrl] runtime event listener error:', err);
    }
  }
}

export function hasRuntimeSubscribers() {
  return runtimeListeners.size > 0;
}

/**
 * 获取当前挂起的 AI 推进确认建议（无则返回 null）
 * @returns {null | {
 *   termCond: string,
 *   atVersionEnd: boolean,
 *   isCompanion: boolean,
 *   nextLabel: string,
 *   unlockedCompanions: Array<Record<string, any>>,
 *   currentDisplay: string,
 *   skipLabel?: string | null,
 *   stamp?: string,
 *   revision?: string
 * }}
 */
export function getPendingAiAdvanceOffer() {
  if (!pendingAiOffer) return null;
  return {
    ...pendingAiOffer,
    unlockedCompanions: Array.isArray(pendingAiOffer.unlockedCompanions)
      ? [...pendingAiOffer.unlockedCompanions]
      : [],
  };
}

/**
 * 更新挂起的 AI 推进确认建议并广播 ai-offer 事件
 * @param {Record<string, any> | null} nextOffer
 */
export function setPendingAiAdvanceOffer(nextOffer) {
  pendingAiOffer = nextOffer ? { ...nextOffer } : null;
  emitRuntimeEvent('ai-offer', { offer: getPendingAiAdvanceOffer() });
}
