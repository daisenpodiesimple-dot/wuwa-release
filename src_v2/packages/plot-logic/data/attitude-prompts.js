/**
 * @file attitude-prompts.js
 * @description 三轴关系复合态度派生、事件节点重置文本与剧情过渡提示词纯数据模块
 */

/**
 * 根据好感度返回角色对主角的情感主干描述（仅表达情感喜恶，不混入信任语义）
 * 未挂载私密模块的同伴在 70+ 档走中性挚友/生死之交文案，避免纯战友强行变爱情
 * @param {number} favorability
 * @param {boolean} isBond
 * @returns {string}
 */
export function getAttitudeByFavorability(favorability, isBond = true) {
  if (favorability < 10) return '对主角心怀戒备与排斥，将其视为不受欢迎的存在，本能地抵触与之有所牵扯';
  if (favorability < 20) return '对主角尚不熟悉，内心未建立明确印象，彼此间谈不上喜恶';
  if (favorability < 30) return '对主角既无特别好感也无明显恶感，视为普通的相识之人';
  if (favorability < 40) return '与主角有过一些往来，算得上脸熟，但还称不上了解，相处仍带客套';
  if (favorability < 50) return '与主角已不再陌生，内心将其视作认识的人，相处时较为自在';
  if (favorability < 60) return '对主角抱有正面的情感倾向，内心愿意与之建立更深的联系';
  if (favorability < 70) return '会不自觉地留意主角的动向，对其颇有好感与欣赏';
  if (!isBond) {
    if (favorability < 80) return '十分看重与主角的情谊，将其视为难得的知交与可靠伙伴';
    if (favorability < 90) return '将主角视作交心的挚友，愿与之并肩同行、分享重要之事';
    if (favorability < 100) return '视主角为无可替代的生死之交，无论身处何境都坚定站在其身旁';
    return '将主角视为此生最珍视的至交与后背可托之人，情谊深厚、牢不可破';
  }
  if (favorability < 80) return '对主角的在意已越过寻常朋友的界限，内心生出难以言说的悸动';
  if (favorability < 90) return '对主角抱有明显的喜爱与倾心，愿意让其走进自己的世界';
  if (favorability < 100) return '对主角怀有真切的爱慕，离开时会牵挂，相见时会安心';
  return '对主角的爱意深沉而坚定，视其为珍视至极、再难割舍的存在';
}

/**
 * 结合好感度、信任度、亲密度与是否挂载私密模块生成复合心理态度描述（不混入「关系定位」标签）
 * @param {{ 好感度?: number, 信任度?: number, 亲密度?: number }} rel
 * @param {boolean} isBond
 * @returns {string}
 */
export function buildRelationAttitude(rel, isBond = true) {
  const safe = rel && typeof rel === 'object' ? rel : {};
  const clamp = (v, fb) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.max(0, Math.min(100, Math.round(n)));
  };
  const fav = clamp(safe.好感度, 20);
  const trust = clamp(safe.信任度, 20);
  const intimacy = clamp(safe.亲密度, 0);

  const trunk = getAttitudeByFavorability(fav, isBond);

  let tail = '';
  if (fav >= 65 && intimacy >= 65 && trust < 35) {
    tail = '虽已有深厚的亲近与情感牵扯，心底却因未解的疑虑仍留着一道戒心';
  } else if (fav >= 65 && trust < 35) {
    tail = isBond ? '但仍留有戒心，心动之余并未彻底交底' : '但仍留有戒心，欣赏之余并未彻底交底';
  } else if (intimacy >= 65 && trust < 35) {
    tail = '即便身体与独处早已越界，心底对主角的真实意图仍存疑虑';
  } else if (fav < 35 && intimacy >= 55) {
    tail = '虽已有颇深私密交集，情感上却依旧带着疏离与别扭';
  } else if (trust >= 70 && intimacy < 30) {
    tail = '彼此可以生死相托，但在私人与肢体边界上仍保持克制';
  } else if (trust >= 80 && intimacy >= 80) {
    tail = isBond ? '无论心事还是体温都已毫无保留地向主角敞开' : '无论心事还是后背都已毫无保留地向主角敞开';
  } else if (trust >= 65 && intimacy >= 55) {
    tail = '言行坦诚且乐于独处亲近，已把主角放进私密圈层';
  } else if (trust >= 65) {
    tail = '对其可靠度颇为认可，遇事愿意坦诚商量与托付';
  } else if (intimacy >= 55) {
    tail = '相处时已卸下拘谨，自然接纳亲近与私人陪伴';
  } else if (fav < 10 && trust < 25) {
    tail = '对主角的言行处处设防，毫无信任可言';
  } else if (trust < 25) {
    tail = '对主角的承诺与动机保持观察，尚未放下防备';
  } else if (intimacy >= 35 && fav >= 40) {
    tail = '彼此已有一定默契，不排斥私下交谈与轻度亲近';
  } else {
    tail = '目前仍维持着礼貌而清晰的相处分寸';
  }

  return `${trunk}，${tail}。`;
}

export const TERM_COND_ADVANCE =
  '（系统指令：剧情已进入新篇章，旧终止条件已失效。请根据当前新章节的剧情走向，在此处重新填写一个合理的章节终止条件）';

export const TERM_COND_JUMP =
  '（系统指令：剧情已发生时空跳转，请根据跳转后的新章节内容，在此处重新填写合理的章节终止条件）';

/**
 * 跳转版本后需要覆写的 `剧情.主线进度` 三字段
 * @param {string} jumpedDisplayString
 */
export function buildJumpedEventFields(jumpedDisplayString) {
  return {
    当前事件: `【${jumpedDisplayString}】的初始阶段。立即停止并结束跳转前的事件，从目标章节的主线事件1开始演绎，不得延续旧章节节点。`,
    当前节点: `【${jumpedDisplayString}】主线事件1的第一个节点；请依据目标章节资料更新为完整节点信息，旧章节节点已全部失效。`,
    下一节点: `请依据【${jumpedDisplayString}】主线事件1的节点顺序填写，禁止沿用跳转前节点。`,
  };
}

/**
 * 推进剧情后需要覆写的 `剧情.主线进度` 三字段
 * @param {string} newDisplayString
 */
export function buildAdvancedEventFields(newDisplayString) {
  return {
    当前事件: `【${newDisplayString}】的初始阶段，处于最新章节的第一部分，请将当前事件和当前节点更新为对应章节的“主线事件1”和其第一个节点，并根据当前所处场景，为全新的剧情进行铺垫和衔接性演绎。`,
    当前节点: '等待AI填入对应节点完整信息',
    下一节点: '等待AI填入对应节点完整信息',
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
 * 强制推进剧情（当前章节尚未演绎完毕）系统过渡提示词
 * @param {string} oldTitle
 * @param {string} newTitle
 */
export function buildForceAdvanceTransPrompt(oldTitle, newTitle) {
  return `【剧情强制推进指示】\n上一章节（尚未完全结束）：${oldTitle}\n当前章节（即将开始）：${newTitle}\n\n用户选择了在当前剧情尚未完全演绎完毕时强制推进至下一章节。过渡期间系统已同时开启上一章节与下一章节的剧情资料：请先简短自然地收束上一章节未完的情节与收尾，再平稳过渡并承接下一章节的开端，避免生硬割裂。`;
}

/**
 * 强制推进时自动填入酒馆输入框的过渡提示词（等待用户微调或直接发送）
 * @param {{ fromTitle?: string, toTitle?: string }} [params]
 */
export function buildForceAdvanceInputPrompt(params = {}) {
  const fromTitle = String(params?.fromTitle || '').trim() || '上一章节';
  const toTitle = String(params?.toTitle || '').trim() || '下一章节';
  return `[剧情推进过渡]\n当前「${fromTitle}」尚未完全演绎完毕，请先简短自然地收束上一章节未完的情节，再顺畅过渡并承接「${toTitle}」的开端展开后续剧情。`;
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

/**
 * 场景直达跳转后需要覆写的 `剧情.主线进度` 三字段
 * @param {string} jumpedDisplayString
 * @param {string} sceneLabel
 * @param {string} [nextSceneLabel='']
 */
export function buildSceneJumpEventFields(jumpedDisplayString, sceneLabel, nextSceneLabel = '') {
  return {
    当前事件: sceneLabel,
    当前节点: `【${jumpedDisplayString}】当前阶段：${sceneLabel}`,
    下一节点: nextSceneLabel || `请依据【${jumpedDisplayString}】当前节点推进后续剧情。`,
  };
}

/**
 * 开启伴星任务时的过渡提示词
 * @param {string} oldTitle
 * @param {string} companionTitle
 * @param {string} characterName
 */
export function buildCompanionEnterTransPrompt(oldTitle, companionTitle, characterName) {
  return `【伴星任务开启指示】\n原定所在节点：${oldTitle}\n即将进入伴星：${characterName}伴星（${companionTitle}）\n\n玩家已选择开启「${characterName}」的伴星任务。请以自然叙事衔接进入该伴星篇章的初始场景，并严格遵循对应伴星大纲与当前节点推进剧情。`;
}

/**
 * 伴星完成或退出返回主线/后日谈断点时的过渡提示词
 * @param {string} characterName
 * @param {string} returnTitle
 * @param {Record<string, any> | null} [progressSnapshot]
 * @param {boolean} [completed=true]
 */
export function buildCompanionReturnTransPrompt(
  characterName,
  returnTitle,
  progressSnapshot = null,
  completed = true
) {
  const curEvent = progressSnapshot?.当前事件 || '';
  const curNode = progressSnapshot?.当前节点 || '';
  const statusLabel = completed ? `已完成「${characterName}」伴星任务` : `已暂离「${characterName}」伴星任务`;
  const resumeHint =
    curEvent && curEvent !== '无'
      ? `此前主线事件「${curEvent}」（节点：${curNode || '待续'}）已自动恢复，请自然承接该断点继续演绎。`
      : '请基于当前时间线与角色状态，自然回到常规交互与后续剧情。';
  return `【返回剧情断点】\n${statusLabel}，现已返回：${returnTitle}\n\n${resumeHint}`;
}
