/**
 * @file task-runners.js
 * @description 飞讯任务处理器兼容门面与第 3 轮待迁移子引擎的声明式桥接注册表
 */

import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getFeixunGroups } from './storage-config.js';
import { getTaskHandler, registerTaskHandler } from './services/task-runner.js';
import { enqueueTask, stopAllFeixunQueueTasks, startQueueProcessor } from './task-queue.js';
import {
  FX_MEDIA_RULE_TEXT,
  parseAiSmsItems,
  processPrivateTask,
  processGroupTask,
  registerChatReplyTaskHandlers,
} from './chat-reply-runner.js';
import { processPokeTask, handlePokeAction, registerPokeTaskHandler } from './poke-runner.js';
import { registerProactiveTaskHandler } from './proactive-engine.js';
import { processMomentsTask } from './moments-engine.js';
import { processForumTask } from './forum-engine.js';
import { processAvailabilityTask } from './availability-store.js';
import { processBountyTask } from './bounty-engine.js';
import { processOracleTask } from './oracle-engine.js';
import { processRedPacketClaimTask, wakeAllRedPacketClaimTasks } from './redpacket-claim-task.js';

export {
  enqueueTask,
  stopAllFeixunQueueTasks,
  startQueueProcessor,
  processPokeTask,
  handlePokeAction,
  FX_MEDIA_RULE_TEXT,
  parseAiSmsItems,
  processPrivateTask,
  processGroupTask,
};

function ensureHandler(type, spec) {
  if (!getTaskHandler(type)) registerTaskHandler(type, spec);
}

/** 确保全部内置与第 3 轮桥接任务类型已在 task-runner 注册表就绪（绝不覆盖已存在的自定义处理器） */
export function ensureBuiltinTaskHandlers() {
  if (!getTaskHandler('private') || !getTaskHandler('group')) registerChatReplyTaskHandlers();
  if (!getTaskHandler('poke')) registerPokeTaskHandler();
  if (!getTaskHandler('proactive')) registerProactiveTaskHandler();

  ensureHandler('moments', {
    isChatTask: false,
    getLabel: (task) => {
      const rf = task.payload?.regionFilter;
      if (task.payload?.mode === 'react') return '正在等待好友回应...';
      return rf && rf !== 'random' ? `正在刷新「${rf}」动态...` : '正在刷新好友动态...';
    },
    run: (task) => processMomentsTask(task),
    onCancel: ({ uiState, uiHooks }) => {
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'moments') {
        uiHooks?.renderMomentsView?.();
      }
    },
  });

  ensureHandler('forum', {
    isChatTask: false,
    getLabel: (task) => {
      const ff = task.payload?.forumFilter;
      const chName = ff && ff !== 'all' ? FORUM_CHANNEL_MAP[ff]?.name || '' : '';
      if (task.payload?.mode === 'feed') return chName ? `正在刷新${chName}...` : '正在刷新索拉论坛...';
      return '正在等待网友回复...';
    },
    run: (task) => processForumTask(task),
    onCancel: ({ uiState, uiHooks }) => {
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'forum') {
        uiHooks?.renderForumView?.();
      }
    },
  });

  ensureHandler('availability', {
    isChatTask: false,
    getLabel: (task) => `正在核验「${getFeixunGroups()?.[task.payload?.groupId]?.name || '群聊'}」成员状态...`,
    run: (task) => processAvailabilityTask(task),
  });

  ensureHandler('redpacket_claim', {
    isChatTask: false,
    yieldToMainChat: false,
    priorityHead: true,
    getLabel: (task) => `群聊「${getFeixunGroups()?.[task.payload?.groupId]?.name || '群聊'}」红包领取中...`,
    run: (task) => processRedPacketClaimTask(task),
    onCancel: () => wakeAllRedPacketClaimTasks(),
  });

  ensureHandler('bounty', {
    isChatTask: false,
    getLabel: () => '正在刷新地区委托...',
    run: (task) => processBountyTask(task),
    onComplete: (_task, { uiHooks }) => uiHooks?.renderBountyView?.(),
    onQueueIdle: ({ uiState, uiHooks }) => {
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'bounty') {
        uiHooks?.renderBountyView?.();
      }
    },
    onCancel: ({ uiState, uiHooks }) => {
      if (uiState) uiState.bountyStatusText = '';
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'bounty') {
        uiHooks?.renderBountyView?.();
      }
    },
  });

  ensureHandler('oracle', {
    isChatTask: false,
    getLabel: (task) => {
      const m = task.payload?.mode;
      return m === 'diagnose' ? '故事神鱼正在核查变量...' : m === 'check_plot' ? '故事神鱼正在检查剧情...' : '故事神鱼正在思考...';
    },
    run: (task) => processOracleTask(task),
    onComplete: (_task, { uiHooks }) => uiHooks?.renderOracleView?.(),
    onQueueIdle: ({ uiState, uiHooks }) => {
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'oracle') {
        uiHooks?.renderOracleView?.();
      }
    },
    onCancel: ({ uiState, uiHooks }) => {
      if (uiState?.activeRootTab === 'discover' && uiState?.activeDiscoverSubView === 'oracle') {
        uiHooks?.renderOracleView?.();
      }
    },
  });

  ensureHandler('radio_bgm', {
    isChatTask: false,
    getLabel: () => '先约电台正在挑选配乐...',
    run: async (task) => {
      if (typeof task.payload?.run === 'function') await task.payload.run(task);
    },
  });
}
