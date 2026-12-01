/**
 * @file attitude-prompts.js
 * @description 好感度态度映射表、事件节点重置文本与剧情过渡提示词纯数据模块
 */

/**
 * 根据好感度返回角色对主角的态度描述（11 档逐字复刻）
 * @param {number} favorability
 * @returns {string}
 */
export function getAttitudeByFavorability(favorability) {
  if (favorability < 10) return '对主角心怀戒备与排斥，将其视为不受欢迎的存在，本能地抵触与之有所牵扯';
  if (favorability < 20) return '对主角尚不熟悉，内心未建立明确印象，彼此间谈不上喜恶';
  if (favorability < 30) return '对主角既无特别好感也无明显恶感，视为普通的相识之人';
  if (favorability < 40) return '与主角有过一些往来，算得上脸熟，但还称不上了解，相处仍带客套';
  if (favorability < 50) return '与主角已不再陌生，内心将其视作认识的人，相处时较为自在';
  if (favorability < 60) return '对主角抱有正面的情感倾向，内心愿意与之建立更深的联系';
  if (favorability < 70) return '会不自觉地留意主角的动向，对方的言行容易牵动自己的情绪';
  if (favorability < 80) return '对主角的在意已越过寻常朋友的界限，内心生出难以言说的悸动';
  if (favorability < 90) return '对主角有明显的喜爱与信赖，愿意让其走进自己的世界';
  if (favorability < 100) return '对主角怀有真切的爱慕，离开时会牵挂，相见时会安心';
  return '对主角的爱意深沉而坚定，视其为珍视至极、再难割舍的存在';
}

export const TERM_COND_ADVANCE =
  '（系统指令：剧情已进入新篇章，旧终止条件已失效。请根据当前新章节的剧情走向，在此处重新填写一个合理的章节终止条件）';

export const TERM_COND_JUMP =
  '（系统指令：剧情已发生时空跳转，请根据跳转后的新章节内容，在此处重新填写合理的章节终止条件）';

/**
 * 跳转版本后需要覆写的事件三字段
 * @param {string} jumpedDisplayString
 */
export function buildJumpedEventFields(jumpedDisplayString) {
  return {
    当前演绎事件: `【${jumpedDisplayString}】的初始阶段。立即停止并结束跳转前的事件，从目标章节的主线事件1开始演绎，不得延续旧章节节点。`,
    当前演绎事件节点: `【${jumpedDisplayString}】主线事件1的第一个节点；请依据目标章节资料更新为完整节点信息，旧章节节点已全部失效。`,
    即将进行的下一个事件节点: `请依据【${jumpedDisplayString}】主线事件1的节点顺序填写，禁止沿用跳转前节点。`,
  };
}

/**
 * 推进剧情后需要覆写的事件三字段
 * @param {string} newDisplayString
 */
export function buildAdvancedEventFields(newDisplayString) {
  return {
    当前演绎事件: `【${newDisplayString}】的初始阶段，处于最新章节的第一部分，请将当前事件和当前节点更新为对应章节的“主线事件1”和其第一个节点，并根据当前所处场景，为全新的剧情进行铺垫和衔接性演绎。`,
    当前演绎事件节点: '等待AI填入对应节点完整信息',
    即将进行的下一个事件节点: '等待AI填入对应节点完整信息',
  };
}

/**
 * 手动控制台推进剧情过渡提示词
 * @param {string} oldTitle
 * @param {string} newTitle
 */
export function buildManualAdvanceTransPrompt(oldTitle, newTitle) {
  return `【剧情推进指示】\n上一章节（刚刚结束）：${oldTitle}\n当前章节（即将开始）：${newTitle}\n\n检测到剧情刚刚发生推进。请基于“上一章节”的结尾与“当前章节”的初始背景，撰写一段流畅自然的过渡剧情，为新篇章进行铺垫，防止剧情割裂。`;
}

/**
 * AI 自动推进确认后过渡提示词
 * @param {string} oldTitle
 * @param {string} newTitle
 */
export function buildAiAdvanceTransPrompt(oldTitle, newTitle) {
  return `【剧情推进指示】\n上一章节：${oldTitle}\n当前章节（即将开始）：${newTitle}\n\n检测到剧情刚刚发生推进。请基于“上一章节”的结尾与“当前章节”的初始背景，撰写一段流畅自然的过渡剧情。`;
}

/**
 * 手动控制台章节跳转过渡提示词
 * @param {string} oldTitle
 * @param {string} targetTitleFull
 */
export function buildManualJumpTransPrompt(oldTitle, targetTitleFull) {
  return `【剧情跳转指示 (UI触发)】\n原定剧情线：${oldTitle}\n跳转目标剧情：${targetTitleFull}\n\n用户已通过控制台强制跳转了时间线/版本。请忽略原有的线性发展，直接根据“跳转目标剧情”的完整设定（包括时间点、事件阶段），以合理的叙事手段（如回忆结束、时间跳跃、梦境醒来、或直接转场）将剧情引导至新的篇章，并做好前后设定的软衔接。`;
}

/**
 * AI 请求跳转经用户确认后的过渡提示词
 * @param {string} oldTitle
 * @param {string} newTitle
 */
export function buildAiJumpTransPrompt(oldTitle, newTitle) {
  return `【剧情跳转指示】\n原定剧情线：${oldTitle}\n跳转目标剧情：${newTitle}\n\n用户同意了AI提出的时间线/版本跳转请求。请忽略原有的线性发展，直接根据“跳转目标剧情”的完整设定，以合理的叙事手段（如回忆结束、时间跳跃、梦境醒来、或直接转场）将剧情引导至新的篇章。`;
}

/**
 * 手动切换后日谈/主线过渡提示词
 * @param {string} newTitle
 * @param {boolean} targetState
 */
export function buildModeToggleTransPrompt(newTitle, targetState) {
  if (targetState) {
    return `【模式切换指示】\n系统警告：用户强制开启了[后日谈/日常模式]（当前对应章节：${newTitle}）。\n\n请立即停止当前的主线紧张剧情，转而描写一段轻松、日常、或事后的温馨场景。这可能意味着一次突然的转场、时间的快速流逝、或者一场梦境的醒来。`;
  }
  return `【模式切换指示】\n系统警告：用户强制关闭了[后日谈]并返回了主线模式（当前对应章节：${newTitle}）。\n\n请立即结束当前的日常氛围，让紧张、严肃的主线剧情重新介入。`;
}
