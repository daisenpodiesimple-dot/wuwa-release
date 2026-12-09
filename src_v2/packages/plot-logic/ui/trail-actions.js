/**
 * @file trail-actions.js
 * @description 漂泊行迹操作弹窗聚合入口（推进/AI建议/撤回与跳转/支线拆分于 advance-actions 与 jump-companion-actions）
 */

export {
  executePlotCommand,
  promptAdvanceLive,
  promptReviewAiOffer,
  promptTogglePostscript,
  promptUndoAction,
} from './advance-actions.js';

export {
  executeClearTempSummaries,
  executeJumpWithHandoff,
  promptExitCompanion,
  promptJumpToChapter,
  promptOpenJumpModal,
  promptStartCompanion,
  promptToggleCompanionDone,
  reopenJumpHandoff,
} from './jump-companion-actions.js';
