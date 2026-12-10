/**
 * @file task-runner.js
 * @description 声明式后台任务处理器注册表、在途/防重检测与 sharedQueue 运行时状态重置管理
 */

import { sharedQueue, syncSharedQueueLength } from '../state.js';
import { registerRuntimeResettable } from './store-kit.js';

/** 确保 sharedQueue 上存在全部任务调度与请求追踪容器（跨热重载存活） */
export function ensureTaskRuntimeState() {
  if (!Array.isArray(sharedQueue.generationQueue)) sharedQueue.generationQueue = [];
  if (!Array.isArray(sharedQueue.summaryQueue)) sharedQueue.summaryQueue = [];
  if (!(sharedQueue.inFlightGenIds instanceof Set)) sharedQueue.inFlightGenIds = new Set();
  if (!(sharedQueue.cancelledGenIds instanceof Set)) sharedQueue.cancelledGenIds = new Set();
  if (!(sharedQueue.inFlightMarkers instanceof Map)) sharedQueue.inFlightMarkers = new Map();
  if (!(sharedQueue.taskHandlers instanceof Map)) sharedQueue.taskHandlers = new Map();
  if (typeof sharedQueue.isQueueRunning !== 'boolean') sharedQueue.isQueueRunning = false;
  if (typeof sharedQueue.isSummaryRunning !== 'boolean') sharedQueue.isSummaryRunning = false;
  if (sharedQueue.activeTaskId === undefined) sharedQueue.activeTaskId = null;
  if (sharedQueue.maskedCharKey === undefined) sharedQueue.maskedCharKey = null;
  if (typeof sharedQueue.currentTaskDesc !== 'string') sharedQueue.currentTaskDesc = '';
  return sharedQueue;
}

const getHandlerMap = () => ensureTaskRuntimeState().taskHandlers;

/**
 * 注册声明式任务处理器（按 type 幂等覆盖，支持并发/去重与停止回调）
 * @param {string} type
 * @param {Record<string, any>} spec
 * @returns {() => void} 取消注册函数
 */
export function registerTaskHandler(type, spec) {
  const key = String(type || '').trim();
  if (!key) throw new TypeError('[task-runner] registerTaskHandler 需要非空的任务类型 type');
  if (!spec || typeof spec !== 'object') throw new TypeError(`[task-runner] 任务处理器 "${key}" 配置必须是对象`);

  const normalized = {
    type: key,
    isChatTask: Boolean(spec.isChatTask),
    groupInterruptible: Boolean(spec.groupInterruptible),
    yieldToMainChat: spec.yieldToMainChat !== false,
    priorityHead: Boolean(spec.priorityHead),
    allowConcurrent: spec.allowConcurrent !== false,
    dedupeKey: typeof spec.dedupeKey === 'function' ? spec.dedupeKey : null,
    getLabel: typeof spec.getLabel === 'function' ? spec.getLabel : null,
    run: typeof spec.run === 'function' ? spec.run : null,
    onComplete: typeof spec.onComplete === 'function' ? spec.onComplete : null,
    onCancel: typeof spec.onCancel === 'function' ? spec.onCancel : null,
    onQueueIdle: typeof spec.onQueueIdle === 'function' ? spec.onQueueIdle : null,
    onDuplicate: typeof spec.onDuplicate === 'function' ? spec.onDuplicate : null,
  };
  const map = getHandlerMap();
  map.set(key, normalized);
  return () => { if (map.get(key) === normalized) map.delete(key); };
}

export function unregisterTaskHandler(type) {
  const key = String(type || '').trim();
  return key ? getHandlerMap().delete(key) : false;
}

export function getTaskHandler(type) {
  const key = String(type || '').trim();
  return key ? getHandlerMap().get(key) || null : null;
}

export function listTaskHandlers() {
  return Array.from(getHandlerMap().values());
}

const getActiveQueuedTasks = () => ensureTaskRuntimeState().generationQueue.filter((t) => t && !t._cancelled);

/** 检测任务或任务类型当前是否处于排队中或执行中 */
export function isTaskInFlight(typeOrFilter, matcherOrCharKey) {
  const rt = ensureTaskRuntimeState();
  const active = getActiveQueuedTasks();
  if (typeOrFilter === undefined || typeOrFilter === null) {
    return Boolean(rt.isQueueRunning || active.length > 0 || rt.inFlightGenIds.size > 0);
  }
  if (typeof typeOrFilter === 'function') return active.some((t) => typeOrFilter(t));
  if (typeof typeOrFilter === 'object') {
    const f = typeOrFilter;
    return active.some((t) => (
      (f.type === undefined || t.type === f.type) &&
      (f.charKey === undefined || t.charKey === f.charKey) &&
      (f.taskId === undefined || t.taskId === f.taskId) &&
      (f.dedupeKey === undefined || resolveTaskDedupeKey(t) === f.dedupeKey)
    ));
  }
  const key = String(typeOrFilter).trim();
  if (!key) return false;
  if (typeof matcherOrCharKey === 'function') return active.some((t) => t.type === key && matcherOrCharKey(t));
  if (typeof matcherOrCharKey === 'string') return active.some((t) => t.type === key && t.charKey === matcherOrCharKey);
  return Boolean(
    active.some((t) => t.type === key || t.taskId === key) || rt.activeTaskId === key || rt.inFlightGenIds.has(key)
  );
}

/** 计算任务的去重键（优先 task._dedupeKey，其次处理器 dedupeKey()） */
export function resolveTaskDedupeKey(task, handlerOverride = null) {
  if (!task || typeof task !== 'object') return '';
  if (typeof task._dedupeKey === 'string' && task._dedupeKey.trim()) return task._dedupeKey.trim();
  const handler = handlerOverride || getTaskHandler(task.type);
  if (!handler?.dedupeKey) return '';
  try {
    const k = handler.dedupeKey(task);
    return typeof k === 'string' ? k.trim() : '';
  } catch { return ''; }
}

/** 查找排队或运行中的冲突重复任务（用于入队防重） */
export function findDuplicateInFlightTask(task, handlerOverride = null) {
  if (!task || typeof task !== 'object') return null;
  const handler = handlerOverride || getTaskHandler(task.type);
  const active = getActiveQueuedTasks();
  if (handler && handler.allowConcurrent === false) {
    const existing = active.find((t) => t.type === task.type);
    if (existing) return existing;
  }
  const key = resolveTaskDedupeKey(task, handler);
  if (!key) return null;
  return active.find((t) => t.type === task.type && resolveTaskDedupeKey(t, handler) === key) || null;
}

export function resolveTaskStatusText(task) {
  const handler = getTaskHandler(task?.type);
  if (handler?.getLabel) {
    try {
      const text = handler.getLabel(task);
      if (typeof text === 'string' && text) return text;
    } catch { /* ignore */ }
  }
  return String(task?.payload?.desc || task?.desc || '正在处理...');
}

export const isChatTaskType = (type) => Boolean(getTaskHandler(type)?.isChatTask);
export const isGroupInterruptibleTaskType = (type) => Boolean(getTaskHandler(type)?.groupInterruptible);
export function shouldTaskYieldToMainChat(task) {
  const handler = getTaskHandler(task?.type);
  return handler ? handler.yieldToMainChat !== false : task?.type !== 'redpacket_claim';
}

export async function executeRegisteredTask(task, ctx = {}) {
  if (!task || task._cancelled) return undefined;
  const handler = getTaskHandler(task.type);
  if (handler?.run) return await handler.run(task, ctx);
  if (typeof task.payload?.run === 'function') return await task.payload.run(task, ctx);
  console.warn(`[task-runner] 未找到任务类型 "${task.type}" 的处理器`);
  return undefined;
}

export async function notifyTaskCompleteHandler(task, ctx = {}) {
  const handler = getTaskHandler(task?.type);
  if (!handler?.onComplete) return;
  try { await handler.onComplete(task, ctx); } catch (err) {
    console.warn(`[task-runner] 任务 "${task?.type}" 完成回调异常:`, err);
  }
}

export function notifyTaskCancelHandlers({ tasks = [], types = [], all = false, reason = 'cancel', uiState = null, uiHooks = null } = {}) {
  const map = getHandlerMap();
  const tasksByType = new Map();
  for (const t of tasks || []) {
    if (!t?.type) continue;
    if (!tasksByType.has(t.type)) tasksByType.set(t.type, []);
    tasksByType.get(t.type).push(t);
  }
  const targets = all
    ? Array.from(map.values())
    : Array.from(new Set([...(types || []), ...tasksByType.keys()].filter(Boolean))).map((tp) => map.get(tp)).filter(Boolean);

  for (const handler of targets) {
    if (!handler.onCancel) continue;
    try {
      handler.onCancel({ type: handler.type, tasks: tasksByType.get(handler.type) || [], all: Boolean(all), reason, uiState, uiHooks });
    } catch (err) {
      console.warn(`[task-runner] 任务 "${handler.type}" 停止回调异常:`, err);
    }
  }
}

export async function notifyQueueIdleHandlers(ctx = {}) {
  for (const handler of getHandlerMap().values()) {
    if (!handler.onQueueIdle) continue;
    try { await handler.onQueueIdle(ctx); } catch (err) {
      console.warn(`[task-runner] 任务 "${handler.type}" 空闲回调异常:`, err);
    }
  }
}

/** 清空任务队列与在途/取消/护盾标记运行时状态（CHAT_CHANGED / teardown / 单测统一调用） */
export function clearTaskRuntimeState(reasonOrOpts = 'manual') {
  const opts = typeof reasonOrOpts === 'object' && reasonOrOpts !== null ? reasonOrOpts : { reason: String(reasonOrOpts || 'manual') };
  const rt = ensureTaskRuntimeState();
  for (const t of rt.generationQueue) {
    if (t && typeof t === 'object') t._cancelled = true;
  }
  rt.generationQueue = [];
  rt.summaryQueue = [];
  rt.isQueueRunning = false;
  rt.queueProcessorToken = null;
  rt.isSummaryRunning = false;
  rt.activeTaskId = null;
  rt.maskedCharKey = null;
  rt.currentTaskDesc = '';
  rt.inFlightGenIds.clear();
  rt.cancelledGenIds.clear();
  rt.inFlightMarkers.clear();
  if (opts.clearHandlers === true) rt.taskHandlers.clear();
  syncSharedQueueLength();
}

export function registerTaskRuntimeReset() {
  if (ensureTaskRuntimeState()._resetRegistered) return;
  sharedQueue._resetRegistered = true;
  registerRuntimeResettable('terminal:task-runtime', (reason) => { clearTaskRuntimeState(reason); });
}
